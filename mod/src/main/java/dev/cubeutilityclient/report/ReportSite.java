package dev.cubeutilityclient.report;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import dev.cubeutilityclient.CubeUtilityClient;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;

/**
 * CubeCraft's report site, reports.cubecraft.net, with the player's own account.
 *
 * <p>The site has two ways in, and the game tries both with what the player typed: the site's own
 * account (an email and password, made in the game with /registerreports), then CubeCraft
 * Passport, the account the forums use (a username or email and password, at
 * passport.cubecraft.net). The password goes only to those two CubeCraft addresses, over HTTPS, and
 * is never kept: after signing in, the sites' cookies are (see {@link SavedSignIn}).
 *
 * <p>Reporting (/sitereport, {@link ReportCommand}) works like the site's own page
 * (/report/create): an offence's evidence fields and player limit come from the site
 * (/report/change_offence), the site's own check (/validate_report) runs before anything is sent,
 * and the report, screenshots and all, is posted to /report as the page's form posts it.
 *
 * <p>Every request runs on one background thread, and every answer arrives on Minecraft's main
 * thread.
 */
public final class ReportSite {
    static final URI SITE = URI.create("https://reports.cubecraft.net/");
    static final String SITE_HOST = "reports.cubecraft.net";
    static final String PASSPORT_HOST = "passport.cubecraft.net";
    /** The player's reports on the website, for "See your reports". */
    public static final URI YOUR_REPORTS = SITE.resolve("/report");
    private static final URI LOGIN = SITE.resolve("/login");
    private static final URI PASSPORT = SITE.resolve("/auth/passport");
    private static final URI CREATE = SITE.resolve("/report/create");
    private static final URI CHANGE_OFFENCE = SITE.resolve("/report/change_offence");
    private static final URI CHANGE_OFFENCE_USERS = SITE.resolve("/report/change_offence/users");
    private static final URI VALIDATE = SITE.resolve("/validate_report");
    private static final URI SEND = SITE.resolve("/report");
    private static final Pattern MAX_EVIDENCE = Pattern.compile("max_evidence\\s*=\\s*(?:parseInt\\(\\s*[\"']?)?(\\d+)");

    private static String userAgent;

    private static final ExecutorService THREAD = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "Cube Utility Client reports");
        t.setDaemon(true);
        return t;
    });

    /** The one copy for the whole game, so a sign-in lasts while it runs. */
    private static ReportSite instance;

    // ------------------------------------------------------------------ what the site says

    /** What a sign-in step came to. */
    public sealed interface SignIn {
        /** Signed in as {@code account} (what the player typed to sign in). */
        record Done(String account) implements SignIn {
        }

        /** Passport asks for the code from the player's authenticator app. */
        record NeedsCode(String message) implements SignIn {
        }

        /** Didn't work; {@code wrongDetails} when the details were refused (not a network problem). */
        record Failed(String message, boolean wrongDetails) implements SignIn {
        }
    }

    /** One offence on the site's list: its number, the token that asks for its evidence, and its name. */
    public record Offence(String value, String token, String name) {
    }

    /** The new-report page: the form's own fields (its token, the network) and the offences. */
    public record NewReport(Map<String, String> fields, List<Offence> offences) {
    }

    /** A choice the site offers, like a language. */
    public record Choice(String value, String name) {
    }

    /**
     * What the site wants with an offence: a video link (and the time in it), screenshots, the
     * chat's language, and how many players one report may name.
     */
    public record Needs(String linkField, String timeField, String fileField, int maxScreenshots, String languageField, List<Choice> languages,
                        int maxUsers) {
        public boolean takesLink() {
            return this.linkField != null;
        }

        public boolean takesScreenshots() {
            return this.fileField != null && this.maxScreenshots > 0;
        }

        public boolean takesLanguage() {
            return this.languageField != null && !this.languages.isEmpty();
        }
    }

    /** A report as the player filled it in. Unused parts (like a link for a chat offence) are left out. */
    public record Report(Offence offence, List<String> users, String link, String time, List<Path> screenshots, String language, String extra) {
    }

    /** How sending went: done (with the site's own words, if any), or the site's reasons for refusing. */
    public sealed interface Sent {
        record Done(String message) implements Sent {
        }

        record Refused(List<String> messages) implements Sent {
        }
    }

    /** A message for the player, like "Can't reach the report site." */
    public static class Problem extends RuntimeException {
        Problem(String message) {
            super(message, null, false, false);
        }
    }

    /** The sign-in ended (the site forgot it): the player signs in again. */
    public static final class SignedOut extends Problem {
        SignedOut() {
            super("Your report site sign-in ended. Sign in again.");
        }
    }

    /** A page as it arrived: where it ended up after redirects, and its HTML. */
    record Page(URI uri, int status, String body) {
        boolean on(String host) {
            return host.equalsIgnoreCase(this.uri.getHost());
        }

        String path() {
            return this.uri.getPath() == null ? "/" : this.uri.getPath();
        }

        List<Html.Form> forms() {
            return Html.forms(this.body, this.uri);
        }
    }

    final CookieJar cookies = new CookieJar();
    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .cookieHandler(this.cookies)
            .followRedirects(HttpClient.Redirect.NORMAL)
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    /** What the player signed in with, once signed in; null while signed out. */
    private volatile String account;
    /** Whether the saved sign-in was looked at yet. */
    private boolean restored;
    /** The Passport form waiting for the authenticator code, and who is signing in. */
    private Html.Form codeForm;
    private String signingIn;

    private ReportSite() {
    }

    public static synchronized ReportSite get() {
        if (instance == null) {
            instance = new ReportSite();
        }
        return instance;
    }

    /** What the player signed in with while signed in, else null. */
    public String account() {
        return this.account;
    }

    // ------------------------------------------------------------------ signing in

    /**
     * Whether the player is signed in: the saved sign-in comes back the first time, and the site is
     * asked. A Passport sign-in that the site forgot is renewed without the password while Passport
     * still remembers this PC. Answers with what the player signed in with, or null when signed out.
     */
    public CompletableFuture<String> check() {
        return this.async(() -> {
            if (!this.restored) {
                this.restored = true;
                String saved = SavedSignIn.load(this.cookies);
                if (saved != null) {
                    this.account = saved;
                }
            }
            if (this.cookies.isEmpty()) {
                this.account = null;
                return null;
            }
            Page page = this.fetch(YOUR_REPORTS);
            if (!signedOut(page)) {
                return this.signedIn(this.account);
            }
            if (this.cookies.has(PASSPORT_HOST, "KEYCLOAK_IDENTITY") || this.cookies.has(PASSPORT_HOST, "KEYCLOAK_IDENTITY_LEGACY")) {
                Page renewed = this.fetch(PASSPORT);
                if (renewed.on(SITE_HOST) && !signedOut(renewed)) {
                    return this.signedIn(this.account);
                }
            }
            this.forget();
            return null;
        });
    }

    /**
     * Signs in with what the player typed. An email tries the site's own account first, then
     * Passport; a username can only be a Passport account.
     */
    public CompletableFuture<SignIn> signIn(String login, String password) {
        String who = login.strip();
        return this.async(() -> {
            this.codeForm = null;
            this.signingIn = who;
            SignIn site = null;
            if (who.contains("@")) {
                site = this.siteSignIn(who, password);
                if (!(site instanceof SignIn.Failed failed) || !failed.wrongDetails()) {
                    return site;
                }
            }
            SignIn passport = this.passportSignIn(who, password);
            if (passport instanceof SignIn.Failed failed && failed.wrongDetails() && site != null) {
                // Neither knew these details: the site's own message says what to do next.
                return site;
            }
            return passport;
        });
    }

    /** The code from the authenticator app, when Passport asked for one. */
    public CompletableFuture<SignIn> code(String code) {
        String digits = code.replaceAll("\\s+", "");
        return this.async(() -> {
            Html.Form form = this.codeForm;
            if (form == null) {
                return new SignIn.Failed("The code timed out. Sign in again.", false);
            }
            Map<String, String> fields = values(form);
            fields.put(form.hasField("totp") ? "totp" : "otp", digits);
            return this.passportAnswer(this.post(URI.create(form.action()), fields));
        });
    }

    /** Signs out: the site forgets the session, and so does this PC. */
    public CompletableFuture<Void> signOut() {
        return this.async(() -> {
            try {
                Page page = this.fetch(YOUR_REPORTS);
                for (Html.Form form : page.forms()) {
                    if (form.action().endsWith("/logout")) {
                        this.post(URI.create(form.action()), values(form));
                        break;
                    }
                }
            } catch (Problem offline) {
                // Signed out on this PC anyway.
            }
            this.forget();
            return null;
        });
    }

    private SignIn siteSignIn(String email, String password) throws IOException, InterruptedException {
        Page login = this.fetch(LOGIN);
        if (!signedOut(login)) {
            return new SignIn.Done(this.signedIn(email));
        }
        Html.Form form = loginForm(login);
        if (form == null) {
            throw new Problem("The report site's sign-in page changed. Sign in on the website for now.");
        }
        Map<String, String> fields = values(form);
        fields.put("email", email);
        fields.put("password", password);
        Page after = this.post(URI.create(form.action()), fields);
        if (!signedOut(after)) {
            return new SignIn.Done(this.signedIn(email));
        }
        String message = siteError(after.body());
        return new SignIn.Failed(message != null ? message : "Wrong email or password.", true);
    }

    private SignIn passportSignIn(String login, String password) throws IOException, InterruptedException {
        Page start = this.fetch(PASSPORT);
        if (start.on(SITE_HOST)) {
            // Passport still knew this PC: no password needed.
            return signedOut(start) ? new SignIn.Failed("The report site didn't take the Passport sign-in.", false) : new SignIn.Done(this.signedIn(login));
        }
        Html.Form form = Html.form(start.forms(), "kc-form-login");
        if (form == null) {
            throw new Problem("Passport's sign-in page changed. Sign in on the website for now.");
        }
        Map<String, String> fields = values(form);
        fields.put("username", login);
        fields.put("password", password);
        fields.put("rememberMe", "on");
        fields.putIfAbsent("credentialId", "");
        return this.passportAnswer(this.post(URI.create(form.action()), fields));
    }

    /** What Passport's answer to a sign-in step means. */
    private SignIn passportAnswer(Page page) {
        if (page.on(SITE_HOST)) {
            this.codeForm = null;
            return signedOut(page) ? new SignIn.Failed("The report site didn't take the Passport sign-in.", false) : new SignIn.Done(this.signedIn(this.signingIn));
        }
        List<Html.Form> forms = page.forms();
        String message = passportMessage(page.body());
        if (Html.form(forms, "kc-form-login") != null) {
            return new SignIn.Failed(message != null ? message : "Wrong username, email or password.", true);
        }
        for (Html.Form form : forms) {
            if ("kc-otp-login-form".equals(form.id()) || form.hasField("otp") || form.hasField("totp")) {
                this.codeForm = form;
                return new SignIn.NeedsCode(message);
            }
        }
        // Verify an email, accept new terms, pick a new password: only the website does those.
        return new SignIn.Failed("Passport wants something first. Sign in once at passport.cubecraft.net, then try again.", false);
    }

    /** Signed in: keep the cookies under what the player signed in with. */
    private String signedIn(String who) {
        this.account = who == null ? "" : who;
        if (this.cookies.changed() || who != null) {
            SavedSignIn.save(this.cookies, this.account);
        }
        return this.account;
    }

    private void forget() {
        this.account = null;
        this.codeForm = null;
        this.cookies.clear();
        SavedSignIn.clear();
    }

    // ------------------------------------------------------------------ reporting

    /** The new-report page: its token and the offences, in the site's order. */
    public CompletableFuture<NewReport> newReport() {
        return this.async(() -> {
            Page page = this.fetch(CREATE);
            if (signedOut(page)) {
                this.forget();
                throw new SignedOut();
            }
            Html.Form form = Html.form(page.forms(), "report_form");
            Html.Field select = form == null ? null : form.field("report-type");
            if (select == null) {
                throw new Problem("The report site's form changed. Report on the website for now.");
            }
            Map<String, String> fields = new LinkedHashMap<>();
            for (Html.Field field : form.fields()) {
                if (field.tag().equals("input") && field.type().equals("hidden") && !field.name().isEmpty()) {
                    fields.put(field.name(), field.value());
                }
            }
            List<Offence> offences = new ArrayList<>();
            for (Html.Option option : select.options()) {
                String token = option.attr("id");
                if (option.hasValue() && !option.disabled() && token != null && !token.isBlank()) {
                    offences.add(new Offence(option.value(), token, option.text()));
                }
            }
            if (offences.isEmpty()) {
                throw new Problem("The report site's form changed. Report on the website for now.");
            }
            this.keepCookies();
            return new NewReport(fields, List.copyOf(offences));
        });
    }

    /** What the site wants with an offence, asked the way its own page asks. */
    public CompletableFuture<Needs> needs(Offence offence) {
        return this.async(() -> {
            Page evidence = this.ajax(CHANGE_OFFENCE, Map.of("token", offence.token()));
            Page users = this.ajax(CHANGE_OFFENCE_USERS, Map.of("token", offence.token()));
            if (signedOut(evidence) || signedOut(users)) {
                this.forget();
                throw new SignedOut();
            }
            String link = null, time = null, file = null, language = null;
            List<Choice> languages = new ArrayList<>();
            for (Html.Field field : Html.fields(evidence.body())) {
                if (field.name().isEmpty()) {
                    continue;
                }
                if (field.tag().equals("select")) {
                    language = field.name();
                    for (Html.Option option : field.options()) {
                        if (option.hasValue() && !option.disabled()) {
                            languages.add(new Choice(option.value(), option.text()));
                        }
                    }
                } else if (field.type().equals("file")) {
                    file = field.name();
                } else if (field.name().equals("time_code") || field.name().contains("time")) {
                    time = field.name();
                } else if (field.tag().equals("input") && link == null) {
                    link = field.name();
                }
            }
            Matcher max = MAX_EVIDENCE.matcher(evidence.body());
            int maxScreenshots = file == null ? 0 : max.find() ? Integer.parseInt(max.group(1)) : 1;
            int maxUsers = 1;
            try {
                JsonObject json = JsonParser.parseString(users.body()).getAsJsonObject();
                if (json.has("multi_user") && json.get("multi_user").getAsInt() == 1 && json.has("max_users")) {
                    maxUsers = Math.max(1, json.get("max_users").getAsInt());
                }
            } catch (RuntimeException notJson) {
                CubeUtilityClient.LOGGER.debug("The report site's player limit wasn't JSON: {}", users.body());
            }
            return new Needs(link, time, file, maxScreenshots, language, List.copyOf(languages), maxUsers);
        });
    }

    /**
     * The site's own check of a report, without sending it (its page runs the same check before
     * sending): what it would refuse, or nothing when it would take the report.
     */
    public CompletableFuture<List<String>> validate(NewReport page, Needs needs, Report report) {
        return this.async(() -> this.checkReport(body(page, needs, report)));
    }

    /**
     * Sends a report: the site's own check first (it explains what's missing or wrong), then the
     * report itself.
     */
    public CompletableFuture<Sent> send(NewReport page, Needs needs, Report report) {
        return this.async(() -> {
            Multipart body = body(page, needs, report);

            // 1. The site's own check, which its page runs before sending too.
            List<String> problems = this.checkReport(body);
            if (!problems.isEmpty()) {
                return new Sent.Refused(problems);
            }

            // 2. The report itself, as the page's form posts it.
            Page after = this.send(HttpRequest.newBuilder(SEND)
                    .header("Content-Type", body.contentType())
                    .POST(body.publisher()));
            if (signedOut(after)) {
                this.forget();
                throw new SignedOut();
            }
            String error = siteError(after.body());
            if (error != null) {
                return new Sent.Refused(List.of(error));
            }
            if (after.path().startsWith("/report/create")) {
                return new Sent.Refused(List.of("The report site didn't take the report. Check it on the website."));
            }
            this.keepCookies();
            String done = Html.textOf(after.body(), "div[^>]*class=\"[^\"]*alert-success");
            return new Sent.Done(done == null ? "" : done.replaceFirst("^×\\s*", "").replaceFirst("^(?i)success!\\s*", "").strip());
        });
    }

    /** The form as the site's page would post it, screenshots and all. */
    private static Multipart body(NewReport page, Needs needs, Report report) throws IOException {
        Multipart body = new Multipart();
        page.fields().forEach(body::text);
        body.text("report-type", report.offence().value());
        if (needs.linkField() != null) {
            body.text(needs.linkField(), report.link() == null ? "" : report.link().strip());
        }
        if (needs.timeField() != null) {
            body.text(needs.timeField(), report.time() == null ? "" : report.time().strip());
        }
        if (needs.fileField() != null) {
            for (Path screenshot : report.screenshots()) {
                body.file(needs.fileField(), screenshot.getFileName().toString(), "image/png", Files.readAllBytes(screenshot));
            }
        }
        if (needs.languageField() != null && report.language() != null) {
            body.text(needs.languageField(), report.language());
        }
        if (needs.maxUsers() > 1) {
            for (String user : report.users()) {
                body.text("user[]", user);
            }
        } else {
            body.text("user", report.users().isEmpty() ? "" : report.users().getFirst());
        }
        body.text("extra-info", report.extra() == null ? "" : report.extra().strip());
        return body;
    }

    /** Runs the site's check (/validate_report) on a report: its complaints, or none. */
    private List<String> checkReport(Multipart body) throws IOException, InterruptedException {
        HttpResponse<String> check = this.raw(HttpRequest.newBuilder(VALIDATE)
                .header("Content-Type", body.contentType())
                .header("X-Requested-With", "XMLHttpRequest")
                .POST(body.publisher()), "*/*");
        if (signedOut(new Page(check.uri(), check.statusCode(), check.body()))) {
            this.forget();
            throw new SignedOut();
        }
        List<String> problems = validationProblems(check.body());
        if (problems == null) {
            throw new Problem("The report site's check answered something unexpected. Report on the website for now.");
        }
        return problems;
    }

    /**
     * The check's complaints: empty when it passed, null when its answer made no sense. It answers
     * {"success":true}, or {"success":false,"error":{"field":["message", …]}} (the site spells it
     * "succcess" in some answers).
     */
    static List<String> validationProblems(String body) {
        JsonObject json;
        try {
            json = JsonParser.parseString(body).getAsJsonObject();
        } catch (RuntimeException notJson) {
            return null;
        }
        for (String key : new String[]{"success", "succcess"}) {
            if (json.has(key) && json.get(key).isJsonPrimitive() && json.get(key).getAsJsonPrimitive().isBoolean() && json.get(key).getAsBoolean()) {
                return List.of();
            }
        }
        List<String> problems = new ArrayList<>();
        JsonElement error = json.get("error");
        if (error != null && error.isJsonObject()) {
            for (Map.Entry<String, JsonElement> entry : error.getAsJsonObject().entrySet()) {
                collect(entry.getValue(), problems);
            }
        } else if (error != null) {
            collect(error, problems);
        }
        if (problems.isEmpty()) {
            problems.add("The report site didn't accept the report.");
        }
        return problems;
    }

    private static void collect(JsonElement element, List<String> into) {
        if (element.isJsonArray()) {
            for (JsonElement item : element.getAsJsonArray()) {
                collect(item, into);
            }
        } else if (element.isJsonPrimitive()) {
            String text = Html.text(element.getAsString());
            if (!text.isBlank()) {
                into.add(text);
            }
        }
    }

    // ------------------------------------------------------------------ reading pages

    /** The site sends signed-out visitors to its login page (and Passport to its own). */
    static boolean signedOut(Page page) {
        return page.on(PASSPORT_HOST) || page.on(SITE_HOST) && (page.path().startsWith("/login") || loginForm(page) != null);
    }

    private static Html.Form loginForm(Page page) {
        if (!page.body().contains("password")) {
            return null;
        }
        for (Html.Form form : page.forms()) {
            if (form.action().endsWith("/login") && form.hasField("password")) {
                return form;
            }
        }
        return null;
    }

    /** The red message the site shows, without its "Error!" label. */
    static String siteError(String html) {
        String text = Html.textOf(html, "div[^>]*class=\"[^\"]*alert-danger");
        if (text == null) {
            return null;
        }
        return text.replaceFirst("^×\\s*", "").replaceFirst("^(?i)error!\\s*", "").strip();
    }

    private static String passportMessage(String html) {
        for (String tag : new String[]{"span[^>]*id=\"input-error", "div[^>]*id=\"input-error", "span[^>]*class=\"[^\"]*kc-feedback-text", "span[^>]*class=\"[^\"]*pf-c-alert__title"}) {
            String text = Html.textOf(html, tag);
            if (text != null) {
                return text;
            }
        }
        return null;
    }

    /** Keeps the saved sign-in in step when the site renewed its cookies. */
    private void keepCookies() {
        if (this.account != null && this.cookies.changed()) {
            SavedSignIn.save(this.cookies, this.account);
        }
    }

    // ------------------------------------------------------------------ requests

    /** Every field a form would send as it stands: hidden ones, checked boxes, chosen options. */
    static Map<String, String> values(Html.Form form) {
        Map<String, String> fields = new LinkedHashMap<>();
        for (Html.Field field : form.fields()) {
            if (field.name().isEmpty() || field.has("disabled")) {
                continue;
            }
            switch (field.type()) {
                case "checkbox", "radio" -> {
                    if (field.checked()) {
                        fields.put(field.name(), field.value().isEmpty() ? "on" : field.value());
                    }
                }
                case "submit", "button", "image", "file", "reset" -> {
                }
                default -> fields.putIfAbsent(field.name(), field.value());
            }
        }
        return fields;
    }

    Page fetch(URI uri) throws IOException, InterruptedException {
        return this.send(HttpRequest.newBuilder(uri).GET());
    }

    Page post(URI uri, Map<String, String> fields) throws IOException, InterruptedException {
        return this.send(HttpRequest.newBuilder(uri)
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(urlEncoded(fields))));
    }

    /** A request the site's page makes with jQuery. */
    private Page ajax(URI uri, Map<String, String> fields) throws IOException, InterruptedException {
        HttpResponse<String> response = this.raw(HttpRequest.newBuilder(uri)
                .header("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8")
                .header("X-Requested-With", "XMLHttpRequest")
                .POST(HttpRequest.BodyPublishers.ofString(urlEncoded(fields))), "*/*");
        return new Page(response.uri(), response.statusCode(), response.body());
    }

    private static String urlEncoded(Map<String, String> fields) {
        StringBuilder body = new StringBuilder();
        for (Map.Entry<String, String> field : fields.entrySet()) {
            if (!body.isEmpty()) {
                body.append('&');
            }
            body.append(URLEncoder.encode(field.getKey(), StandardCharsets.UTF_8)).append('=').append(URLEncoder.encode(field.getValue(), StandardCharsets.UTF_8));
        }
        return body.toString();
    }

    Page send(HttpRequest.Builder request) throws IOException, InterruptedException {
        HttpResponse<String> response = this.raw(request, "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
        return new Page(response.uri(), response.statusCode(), response.body());
    }

    private HttpResponse<String> raw(HttpRequest.Builder request, String accept) throws IOException, InterruptedException {
        HttpResponse<String> response;
        try {
            response = this.http.send(request
                    .header("User-Agent", userAgent())
                    .header("Accept", accept)
                    .header("Accept-Language", "en")
                    .timeout(Duration.ofSeconds(45))
                    .build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (IOException offline) {
            throw new Problem("Can't reach the report site. Check your internet connection.");
        }
        URI uri = response.uri();
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        if (!host.equals(SITE_HOST) && !host.equals(PASSPORT_HOST)) {
            throw new Problem("The report site sent the game somewhere else (" + host + "). Report on the website for now.");
        }
        if (response.statusCode() == 419) {
            // Laravel's answer to an expired form token: the session behind it is gone.
            throw new SignedOut();
        }
        if (response.statusCode() == 429) {
            throw new Problem("The report site asks to slow down. Wait a minute and try again.");
        }
        if (response.statusCode() >= 500) {
            throw new Problem("The report site has a problem right now (" + response.statusCode() + "). Try again in a while.");
        }
        return response;
    }

    /** The client and its version, so CubeCraft can tell these requests apart from a browser's. */
    private static String userAgent() {
        if (userAgent == null) {
            userAgent = "CubeUtilityClient/" + FabricLoader.getInstance().getModContainer(CubeUtilityClient.ID)
                    .map(mod -> mod.getMetadata().getVersion().getFriendlyString()).orElse("dev") + " (Minecraft; in-game reports)";
        }
        return userAgent;
    }

    /** A multipart/form-data body, as a browser sends a form with files. */
    static final class Multipart {
        private static final SecureRandom RANDOM = new SecureRandom();
        private final String boundary = "----CubeUtilityClient" + randomHex();
        private final List<byte[]> parts = new ArrayList<>();

        void text(String name, String value) {
            this.parts.add(("--" + this.boundary + "\r\nContent-Disposition: form-data; name=\"" + quoted(name) + "\"\r\n\r\n" + value + "\r\n")
                    .getBytes(StandardCharsets.UTF_8));
        }

        void file(String name, String filename, String type, byte[] data) {
            this.parts.add(("--" + this.boundary + "\r\nContent-Disposition: form-data; name=\"" + quoted(name) + "\"; filename=\"" + quoted(filename)
                    + "\"\r\nContent-Type: " + type + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            this.parts.add(data);
            this.parts.add("\r\n".getBytes(StandardCharsets.UTF_8));
        }

        String contentType() {
            return "multipart/form-data; boundary=" + this.boundary;
        }

        HttpRequest.BodyPublisher publisher() {
            List<byte[]> all = new ArrayList<>(this.parts);
            all.add(("--" + this.boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
            return HttpRequest.BodyPublishers.ofByteArrays(all);
        }

        private static String quoted(String text) {
            return text.replace("\"", "%22").replace("\r", "").replace("\n", "");
        }

        private static String randomHex() {
            byte[] bytes = new byte[12];
            RANDOM.nextBytes(bytes);
            return HexFormat.of().formatHex(bytes);
        }
    }

    interface Step<T> {
        T run() throws IOException, InterruptedException;
    }

    /** Runs a step on the background thread; its answer (or failure) arrives on the main thread. */
    <T> CompletableFuture<T> async(Step<T> step) {
        CompletableFuture<T> done = new CompletableFuture<>();
        THREAD.execute(() -> {
            T value;
            try {
                value = step.run();
            } catch (Throwable error) {
                Throwable shown = error instanceof Problem ? error : new Problem("Something went wrong talking to the report site.");
                if (!(error instanceof Problem)) {
                    CubeUtilityClient.LOGGER.warn("Report site request failed", error);
                }
                Minecraft.getInstance().execute(() -> done.completeExceptionally(shown));
                return;
            }
            Minecraft.getInstance().execute(() -> done.complete(value));
        });
        return done;
    }

    /** The message to show for a failed step. */
    public static String message(Throwable error) {
        Throwable cause = error instanceof CompletionException && error.getCause() != null ? error.getCause() : error;
        return cause instanceof Problem ? cause.getMessage() : "Something went wrong talking to the report site.";
    }

    /** Whether a failed step means the sign-in ended. */
    public static boolean signedOut(Throwable error) {
        Throwable cause = error instanceof CompletionException && error.getCause() != null ? error.getCause() : error;
        return cause instanceof SignedOut;
    }
}
