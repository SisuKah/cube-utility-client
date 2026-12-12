package dev.cubeutilityclient.report;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.net.URI;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.Test;

/**
 * The report site's pages and answers as they looked on 2026-12-12 (reports.cubecraft.net and
 * passport.cubecraft.net), trimmed to what the game reads.
 */
public class ReportSiteTest {
    private static final String LOGIN = """
            <form action="/login" method="post">
            	<input type="hidden" name="_token" value="tok123">
            	<input type="hidden" name="redirect" value="https://reports.cubecraft.net/report">
            	<div class="form-group"><input type="text" name="email" class="form-control" id="email" value="" placeholder="jsmith@myemail.com"></div>
            	<div class="form-group"><input type="password" name="password" class="form-control" id="password" placeholder="&bull;&bull;"></div>
            	<button class="btn btn-success form-control">Login</button>
            </form>""";

    private static final String LOGIN_FAILED = """
            <div class="alert alert-danger">
            	<button type="button" class="close" data-dismiss="alert" aria-hidden="true">×</button>
            	<strong>Error!</strong> Incorrect login details, if you haven't already please go in game and type /registerreports and follow the link to register your account
            </div>""" + LOGIN;

    private static final String PASSPORT = """
            <form id="kc-form-login" onsubmit="login.disabled = true; return true;" action="https://passport.cubecraft.net/auth/realms/cubecraft-passport/login-actions/authenticate?session_code=abc&amp;execution=e1&amp;client_id=reports&amp;tab_id=t1" method="post">
            <input tabindex="1" id="username" class="pf-c-form-control" name="username" value=""  type="text" autofocus autocomplete="off" />
            <input tabindex="2" id="password" class="pf-c-form-control" name="password" type="password" autocomplete="off" />
            <input tabindex="3" id="rememberMe" name="rememberMe" type="checkbox">
            <input type="hidden" id="id-hidden-input" name="credentialId" />
            <input tabindex="4" class="pf-c-button" name="login" id="kc-login" type="submit" value="Sign In"/>
            </form>""";

    private static final String CREATE = """
            <form action="/report" method="post" enctype="multipart/form-data" id="report_form">
            	<input type="hidden" name="_token" value="tok123">
            	<input type="hidden" name="network" id="network" value="java">
            	<select name="report-type" class="form-control" id="report-type-select">
            		<option class="disable-option" id="offence">Please select an offence</option>
            		<option value="26" id="FpzEjsZeHdUGZyFnRNZW">Inappropriate Username</option>
            		<option value="33" id="hYGhaWbVDZQFS0VnxHjy">Use of illegal modifications (Kill Aura)</option>
            		<option value="43" id="mEFnHLmGXCNBXv6HG2xA">Inappropriate Messages</option>
            	</select>
            	<div id="evidence-div"></div>
            	<input type="text" name="user" class="form-control" id="user-text" placeholder="The person you are reporting">
            	<textarea name="extra-info" id="extra-info-textarea" cols="30" rows="10" class="form-control"></textarea>
            	<button class="btn btn-success create-report" disabled="disabled">Submit report</button>
            </form>""";

    private static final String CHAT_EVIDENCE = """
            <div class="form-group">
            	<label>Evidence (max: 5 screenshots):</label>
            	<input type="file" name="evidence[]" class="screenshot-input" id="evidence-file">
            	<div id="more-screenshots"></div>
            </div>
            <script>
            	max_evidence = parseInt("5");
            </script>
            <label for="set-language-select">Set the language the report is in:</label>
            <select class="form-control" name="set_language" id="set-language-select">
            	<option id="language" class="disable-option">Please select a language</option>
            	<option value="1" id="Kq1jhdgmovPX9ZADXItW">English</option>
            	<option value="2" id="GoOHcETThpXW77PS2cUj">Nederlands</option>
            	<option value="3" id="2ESzEOUHsQkfBUf99lyT">Espa&ntilde;ol</option>
            	<option value="4" id="yEBH7decG2OJtmUqTlET">Other</option>
            </select>""";

    @Test
    public void readsTheLoginForm() {
        List<Html.Form> forms = Html.forms(LOGIN, URI.create("https://reports.cubecraft.net/login"));
        assertEquals(1, forms.size());
        Html.Form form = forms.getFirst();
        assertEquals("https://reports.cubecraft.net/login", form.action());
        assertEquals("post", form.method());
        Map<String, String> values = ReportSite.values(form);
        assertEquals("tok123", values.get("_token"));
        assertEquals("https://reports.cubecraft.net/report", values.get("redirect"));
        assertTrue(values.containsKey("email"));
        assertTrue(values.containsKey("password"));
    }

    @Test
    public void readsTheSitesErrorWithoutItsLabel() {
        assertEquals("Incorrect login details, if you haven't already please go in game and type /registerreports and follow the link to register your account",
                ReportSite.siteError(LOGIN_FAILED));
        assertNull(ReportSite.siteError(LOGIN));
    }

    @Test
    public void readsPassportsFormAndLeavesTheCheckboxOut() {
        Html.Form form = Html.form(Html.forms(PASSPORT, URI.create("https://passport.cubecraft.net/auth/realms/x/protocol/openid-connect/auth")), "kc-form-login");
        assertNotNull(form);
        assertEquals("https://passport.cubecraft.net/auth/realms/cubecraft-passport/login-actions/authenticate?session_code=abc&execution=e1&client_id=reports&tab_id=t1",
                form.action());
        Map<String, String> values = ReportSite.values(form);
        assertFalse(values.containsKey("rememberMe"));
        assertFalse(values.containsKey("login"));
        assertEquals("", values.get("credentialId"));
    }

    @Test
    public void readsTheOffencesWithTheirTokens() {
        Html.Form form = Html.form(Html.forms(CREATE, URI.create("https://reports.cubecraft.net/report/create")), "report_form");
        assertNotNull(form);
        Html.Field select = form.field("report-type");
        assertEquals(4, select.options().size());
        assertFalse(select.options().get(0).hasValue());
        Html.Option killAura = select.options().get(2);
        assertEquals("33", killAura.value());
        assertEquals("hYGhaWbVDZQFS0VnxHjy", killAura.attr("id"));
        assertEquals("Use of illegal modifications (Kill Aura)", killAura.text());
        assertTrue(form.field("extra-info").tag().equals("textarea"));
    }

    @Test
    public void readsAChatOffencesEvidenceFields() {
        List<Html.Field> fields = Html.fields(CHAT_EVIDENCE);
        assertEquals("evidence[]", fields.get(0).name());
        assertEquals("file", fields.get(0).type());
        Html.Field language = fields.get(1);
        assertEquals("set_language", language.name());
        assertEquals("Español", language.options().get(3).text());
        assertTrue(CHAT_EVIDENCE.matches("(?s).*max_evidence\\s*=\\s*parseInt\\(\"5\"\\).*"));
    }

    @Test
    public void understandsTheChecksAnswers() {
        assertEquals(List.of(), ReportSite.validationProblems("{\"success\":true}"));
        assertEquals(List.of("Please use a valid youtube link"),
                ReportSite.validationProblems("{\"success\":false,\"error\":{\"evidence\":[\"Please use a valid youtube link\"]}}"));
        // The site spells it with three c's in some answers.
        assertEquals(List.of("That user has never logged into the server."),
                ReportSite.validationProblems("{\"succcess\":false,\"error\":{\"error\":\"That user has never logged into the server.\"}}"));
        assertNull(ReportSite.validationProblems("<html>Server Error</html>"));
    }

    @Test
    public void offencesGetShortNamesPlayersCanType() {
        assertEquals("killaura", Offences.slug("Use of illegal modifications (Kill Aura)"));
        assertEquals("speed", Offences.slug("Use of illegal modifications (Speed / Bunnyhop)"));
        assertEquals("othercheats", Offences.slug("Use of illegal modifications (Others: Auto Armor, Auto Loot, Scaffold, X-Ray)"));
        assertEquals("messages", Offences.slug("Inappropriate Messages"));
        assertEquals("username", Offences.slug("Inappropriate Username"));
        assertEquals("teaming", Offences.slug("Teaming / Cross-Teaming"));
        assertEquals("voicechat", Offences.slug("Labymod Voice Chat"));

        Set<String> slugs = new HashSet<>();
        for (Offences.Entry entry : Offences.entries()) {
            assertTrue("two offences share " + entry.slug(), slugs.add(entry.slug()));
        }
        assertEquals(25, slugs.size());

        List<ReportSite.Offence> site = List.of(
                new ReportSite.Offence("33", "a", "Use of illegal modifications (Kill Aura)"),
                new ReportSite.Offence("36", "b", "Use of illegal modifications (Others: Auto Armor, Auto Loot, Scaffold, X-Ray)"),
                new ReportSite.Offence("43", "c", "Inappropriate Messages"),
                new ReportSite.Offence("46", "d", "Chat Trolling"));
        assertEquals("33", Offences.match(site, "killaura").value());
        assertEquals("33", Offences.match(site, "Kill-Aura").value());
        assertEquals("36", Offences.match(site, "scaffold").value());
        assertEquals("43", Offences.match(site, "swearing").value());
        assertEquals("46", Offences.match(site, "chattrolling").value());
        assertEquals("43", Offences.match(site, "43").value());
        assertNull(Offences.match(site, "flying"));
    }

    @Test
    public void cookiesGoBackTheWayBrowsersSendThem() throws Exception {
        CookieJar jar = new CookieJar();
        URI site = URI.create("https://reports.cubecraft.net/login");
        String expires = ZonedDateTime.now().plusDays(8).format(DateTimeFormatter.RFC_1123_DATE_TIME);
        jar.put(site, Map.of("Set-Cookie", List.of(
                "XSRF-TOKEN=eyJpdiI6%3D; expires=" + expires + "; Max-Age=720000; path=/",
                "laravel_session=abc; expires=" + expires + "; Max-Age=720000; path=/; HttpOnly")));
        URI passport = URI.create("https://passport.cubecraft.net/auth/realms/cubecraft-passport/protocol/openid-connect/auth");
        jar.put(passport, Map.of("Set-Cookie", List.of(
                "AUTH_SESSION_ID=xyz.node1; Version=1; Path=/auth/realms/cubecraft-passport/; SameSite=None; Secure; HttpOnly",
                "KC_RESTART=; Version=1; Expires=Thu, 01-Jan-1970 00:00:10 GMT; Max-Age=0; Path=/auth/realms/cubecraft-passport/; Secure; HttpOnly")));

        assertEquals(List.of("XSRF-TOKEN=eyJpdiI6%3D; laravel_session=abc"), jar.get(URI.create("https://reports.cubecraft.net/report"), Map.of()).get("Cookie"));
        // Keycloak's Version=1 cookie goes back as a plain name=value, and only under its path.
        assertEquals(List.of("AUTH_SESSION_ID=xyz.node1"),
                jar.get(URI.create("https://passport.cubecraft.net/auth/realms/cubecraft-passport/login-actions/authenticate"), Map.of()).get("Cookie"));
        assertTrue(jar.get(URI.create("https://passport.cubecraft.net/other"), Map.of()).isEmpty());
        assertTrue(jar.get(URI.create("http://passport.cubecraft.net/auth/realms/cubecraft-passport/x"), Map.of()).isEmpty());
        assertFalse(jar.has("passport.cubecraft.net", "KC_RESTART"));
        // Another site can't set or read these.
        jar.put(URI.create("https://evil.example/"), Map.of("Set-Cookie", List.of("laravel_session=stolen; Domain=reports.cubecraft.net; Path=/")));
        assertEquals("abc", jar.value("reports.cubecraft.net", "laravel_session"));

        CookieJar copy = new CookieJar();
        copy.fromJson(jar.toJson());
        assertEquals(jar.get(URI.create("https://reports.cubecraft.net/report"), Map.of()), copy.get(URI.create("https://reports.cubecraft.net/report"), Map.of()));
    }
}
