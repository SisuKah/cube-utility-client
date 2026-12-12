package dev.cubeutilityclient.report;

import static net.fabricmc.fabric.api.client.command.v2.ClientCommands.argument;
import static net.fabricmc.fabric.api.client.command.v2.ClientCommands.literal;

import com.mojang.brigadier.StringReader;
import com.mojang.brigadier.arguments.ArgumentType;
import com.mojang.brigadier.arguments.StringArgumentType;
import com.mojang.brigadier.context.CommandContext;
import com.mojang.brigadier.exceptions.CommandSyntaxException;
import com.mojang.brigadier.exceptions.SimpleCommandExceptionType;
import com.mojang.brigadier.suggestion.Suggestions;
import com.mojang.brigadier.suggestion.SuggestionsBuilder;
import java.nio.file.Files;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Pattern;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.command.v2.FabricClientCommandSource;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;

/**
 * /sitereport: reports a player on reports.cubecraft.net without leaving the game.
 *
 * <pre>
 * /sitereport &lt;player&gt; &lt;offence&gt; &lt;YouTube link&gt; [time] [extra info]   cheating, teaming, trolling…
 * /sitereport &lt;player&gt; &lt;offence&gt; [extra info]                         chat: sends the newest screenshot
 * /sitereport login | logout | send | cancel
 * </pre>
 *
 * Tab offers the players in the tab list (and those seen in the last three hours) and the site's
 * offences by short name. Several players go comma-separated (Steve,Alex). The site's own check
 * runs first, so its complaints show straight away; a report that passes shows in chat with
 * [Send report], and only that click (or /sitereport send) sends it. CubeCraft's own /report, the
 * in-game report to staff, stays as it is.
 */
public final class ReportCommand {
    public static final String NAME = "sitereport";
    /** A screenshot from [Report] or F2 counts as "this one" for this long. */
    private static final long FRESH = Duration.ofMinutes(15).toMillis();
    private static final long PENDING_FOR = Duration.ofMinutes(10).toMillis();
    private static final Pattern TIME = Pattern.compile("\\d{1,2}:\\d{2}(:\\d{2})?");
    private static final String MEDAL = "CubeCraft's report site only takes YouTube links, not Medal. In Medal, open the clip, share it to YouTube (unlisted is fine), and use that link.";

    /** What the player typed. */
    private record Request(String players, String offence, String evidence) {
    }

    /** A report the site's check passed, waiting for [Send report]. */
    private record Prepared(long id, Request request, ReportSite.NewReport page, ReportSite.Needs needs, ReportSite.Report report, long at) {
    }

    /** Something the player has to change, said in chat. */
    private static final class Refusal extends Exception {
        Refusal(String message) {
            super(message, null, false, false);
        }
    }

    private static final Map<String, ReportSite.Needs> NEEDS = new HashMap<>();
    private static Prepared pending;
    private static long nextId = 1;
    private static boolean working;
    private static Screenshots.Shot picked;
    private static long pickedAt;
    /** The report that waited for a sign-in, tried again once signed in. */
    private static Request afterSignIn;
    /** A screen to open on the next tick: chat closes itself right after running a command. */
    private static Screen openNext;

    private ReportCommand() {
    }

    public static void register() {
        // login, logout, send and cancel are words in the player's place rather than subcommands, so
        // Tab right after /sitereport offers only players (the chat buttons do those four anyway).
        ClientCommandRegistrationCallback.EVENT.register((dispatcher, context) -> dispatcher.register(literal(NAME)
                .executes(c -> help())
                .then(argument("player", new Names()).suggests(ReportCommand::suggestPlayers)
                        .executes(c -> word(c.getArgument("player", String.class)))
                        .then(argument("offence", StringArgumentType.word()).suggests(ReportCommand::suggestOffences)
                                .executes(c -> prepare(new Request(c.getArgument("player", String.class), StringArgumentType.getString(c, "offence"), "")))
                                .then(argument("evidence", StringArgumentType.greedyString()).suggests(ReportCommand::suggestEvidence)
                                        .executes(c -> prepare(new Request(c.getArgument("player", String.class), StringArgumentType.getString(c, "offence"),
                                                StringArgumentType.getString(c, "evidence")))))))));
    }

    /** Every tick: opens the sign-in box once chat is out of the way. */
    public static void tick(Minecraft minecraft) {
        if (openNext != null && (minecraft.gui.screen() == null || minecraft.gui.screen() instanceof ChatScreen)) {
            Screen screen = openNext;
            openNext = null;
            minecraft.gui.setScreen(screen);
        }
    }

    // ------------------------------------------------------------------ commands

    private static int help() {
        ReportChat.say(ReportChat.text("Report a player on reports.cubecraft.net, with your report site account."));
        ReportChat.say(ReportChat.dim("/" + NAME + " <player> <offence> <YouTube link> [time] [extra info]")
                .append(ReportChat.text(" for cheating, teaming, trolling and the like.")));
        ReportChat.say(ReportChat.dim("/" + NAME + " <player> <offence> [extra info]")
                .append(ReportChat.text(" for chat: sends your newest screenshot (F2 with chat open).")));
        ReportChat.say(ReportChat.text("Tab picks the player and the offence. Several players: Steve,Alex."));
        ReportSite.get().check().whenComplete((account, error) -> {
            if (error != null) {
                ReportChat.problem(ReportSite.message(error));
            } else if (account == null) {
                ReportChat.say(ReportChat.text("Not signed in. ").append(ReportChat.signInButton()));
            } else {
                ReportChat.say(ReportChat.dim("Signed in" + (account.isEmpty() ? "" : " as " + account) + ". /" + NAME + " logout signs out."));
            }
        });
        return 1;
    }

    /** /sitereport with one word: login, logout, send or cancel, or a player still waiting for the offence. */
    private static int word(String word) {
        switch (word.toLowerCase(Locale.ROOT)) {
            case "login", "signin" -> openSignIn();
            case "logout", "signout" -> logout();
            case "send" -> send(pending == null ? -1L : pending.id());
            case "cancel" -> cancel(pending == null ? -1L : pending.id());
            default -> ReportChat.problem("What did " + word + " do? /" + NAME + " " + word + " <offence> …, and Tab shows the offences.");
        }
        return 1;
    }

    private static int logout() {
        ReportSite.get().signOut().whenComplete((done, error) -> ReportChat.say("Signed out of the report site on this PC."));
        pending = null;
        return 1;
    }

    /** Opens the sign-in box (after chat closes, when it came from a command). */
    static void openSignIn() {
        openNext = new SignInScreen(null, ReportCommand::signedIn);
    }

    private static void askToSignIn() {
        ReportChat.say(ReportChat.text("Sign in to the report site first: ").append(ReportChat.signInButton())
                .append(ReportChat.dim(" (or /" + NAME + " login)")));
    }

    /** The sign-in box worked: say so, and try the report that waited for it. */
    private static void signedIn(String account) {
        ReportChat.say(ReportChat.text("Signed in to the report site" + (account == null || account.isEmpty() ? "." : " as " + account + ".")));
        Request waiting = afterSignIn;
        afterSignIn = null;
        if (waiting != null) {
            prepare(waiting);
        }
    }

    /** The [Report] button after a screenshot: that screenshot goes with the next report. */
    static void pickScreenshot(Screenshots.Shot shot) {
        if (shot == null) {
            return;
        }
        picked = shot;
        pickedAt = System.currentTimeMillis();
    }

    // ------------------------------------------------------------------ preparing

    private static int prepare(Request request) {
        if (working) {
            ReportChat.problem("Still busy with the last report. One moment.");
            return 0;
        }
        List<String> users = new ArrayList<>();
        for (String name : request.players.split(",")) {
            String trimmed = name.strip();
            if (trimmed.isEmpty()) {
                continue;
            }
            if (!RecentPlayers.validName(trimmed)) {
                ReportChat.problem("\"" + trimmed + "\" isn't a Minecraft name.");
                return 0;
            }
            if (users.stream().noneMatch(trimmed::equalsIgnoreCase)) {
                users.add(trimmed);
            }
        }
        if (users.isEmpty()) {
            ReportChat.problem("Who are you reporting? /" + NAME + " <player> <offence> …");
            return 0;
        }
        pending = null;
        working = true;
        ReportChat.say(ReportChat.dim("Checking with the report site…"));
        ReportSite site = ReportSite.get();
        site.check().whenComplete((account, error) -> {
            if (error != null) {
                failed(error, request);
                return;
            }
            if (account == null) {
                working = false;
                afterSignIn = request;
                askToSignIn();
                return;
            }
            site.newReport().whenComplete((page, pageError) -> {
                if (pageError != null) {
                    failed(pageError, request);
                    return;
                }
                Offences.remember(page.offences());
                ReportSite.Offence offence = Offences.match(page.offences(), request.offence);
                if (offence == null) {
                    working = false;
                    ReportChat.problem("No offence called \"" + request.offence + "\". Press Tab after the player's name to pick one.");
                    return;
                }
                needs(site, offence).whenComplete((needs, needsError) -> {
                    if (needsError != null) {
                        failed(needsError, request);
                        return;
                    }
                    ReportSite.Report report;
                    try {
                        report = build(users, offence, needs, request.evidence);
                    } catch (Refusal refusal) {
                        working = false;
                        ReportChat.problem(refusal.getMessage());
                        return;
                    }
                    site.validate(page, needs, report).whenComplete((problems, checkError) -> {
                        if (checkError != null) {
                            failed(checkError, request);
                            return;
                        }
                        working = false;
                        if (!problems.isEmpty()) {
                            for (String problem : problems) {
                                ReportChat.problem("The report site says: " + problem);
                            }
                            return;
                        }
                        pending = new Prepared(nextId++, request, page, needs, report, System.currentTimeMillis());
                        preview(pending);
                    });
                });
            });
        });
        return 1;
    }

    private static void failed(Throwable error, Request request) {
        working = false;
        if (ReportSite.signedOut(error)) {
            afterSignIn = request;
            ReportChat.problem(ReportSite.message(error));
            askToSignIn();
        } else {
            ReportChat.problem(ReportSite.message(error));
        }
    }

    /** What the site wants with an offence; it never changes while the game runs, so it's asked once. */
    private static CompletableFuture<ReportSite.Needs> needs(ReportSite site, ReportSite.Offence offence) {
        ReportSite.Needs known = NEEDS.get(offence.value());
        if (known != null) {
            return CompletableFuture.completedFuture(known);
        }
        return site.needs(offence).thenApply(needs -> {
            NEEDS.put(offence.value(), needs);
            return needs;
        });
    }

    /** The report from what was typed, checked against what the offence takes. */
    private static ReportSite.Report build(List<String> users, ReportSite.Offence offence, ReportSite.Needs needs, String evidence) throws Refusal {
        String link = null, time = null, language = null;
        boolean wantScreenshot = false;
        List<Screenshots.Shot> shots = new ArrayList<>();
        List<String> extra = new ArrayList<>();
        for (String token : evidence.strip().split("\\s+")) {
            if (token.isEmpty()) {
                continue;
            }
            String lower = token.toLowerCase(Locale.ROOT);
            if (needs.takesLink() && link == null && looksLikeLink(lower)) {
                link = token;
            } else if (needs.takesLink() && time == null && TIME.matcher(token).matches()) {
                time = token;
            } else if (lower.equals("screenshot") || lower.equals("screenshots")) {
                wantScreenshot = true;
            } else if (needs.takesLanguage() && language == null && language(needs, lower) != null) {
                language = language(needs, lower);
            } else if (Screenshots.byName(token) != null) {
                Screenshots.Shot shot = Screenshots.byName(token);
                if (shots.stream().noneMatch(s -> s.path().equals(shot.path()))) {
                    shots.add(shot);
                }
            } else {
                extra.add(token);
            }
        }
        if (link != null && link.toLowerCase(Locale.ROOT).contains("medal.tv")) {
            throw new Refusal(MEDAL);
        }
        if (!needs.takesScreenshots() && (wantScreenshot || !shots.isEmpty())) {
            throw new Refusal(shortName(offence) + " needs a video: a YouTube link, not screenshots.");
        }
        if (needs.takesScreenshots() && shots.isEmpty() && (wantScreenshot || link == null)) {
            long now = System.currentTimeMillis();
            Screenshots.Shot shot = picked != null && now - pickedAt <= FRESH && Files.isRegularFile(picked.path()) ? picked : Screenshots.newestWithin(FRESH);
            if (shot == null && wantScreenshot) {
                List<Screenshots.Shot> recent = Screenshots.recent();
                shot = recent.isEmpty() ? null : recent.getFirst();
            }
            if (shot != null) {
                shots.add(shot);
            }
        }
        for (Screenshots.Shot shot : shots) {
            if (Screenshots.tooOld(shot)) {
                throw new Refusal(shot.shortName() + " is older than 14 days, and the report site doesn't take evidence that old.");
            }
        }
        if (shots.size() > needs.maxScreenshots() && needs.takesScreenshots()) {
            throw new Refusal(shortName(offence) + " reports take up to " + needs.maxScreenshots() + " screenshots.");
        }
        if (needs.takesLink() && !needs.takesScreenshots() && link == null) {
            throw new Refusal(shortName(offence) + " needs your video's YouTube link: /" + NAME + " <player> " + Offences.slug(offence.name()) + " <link> [time]");
        }
        if (needs.takesScreenshots() && !needs.takesLink() && shots.isEmpty()) {
            throw new Refusal("Take a screenshot with chat open (F2), then report again: your newest one from the last 15 minutes goes with it.");
        }
        if (needs.takesScreenshots() && needs.takesLink() && shots.isEmpty() && link == null) {
            throw new Refusal(shortName(offence) + " needs a YouTube link or a screenshot (F2).");
        }
        if (users.size() > needs.maxUsers()) {
            throw new Refusal(shortName(offence) + " reports take " + (needs.maxUsers() == 1 ? "one player" : "up to " + needs.maxUsers() + " players") + ".");
        }
        if (needs.takesLanguage() && language == null) {
            language = defaultLanguage(needs);
        }
        return new ReportSite.Report(offence, List.copyOf(users), link == null ? "" : link, time == null ? "" : time,
                needs.takesScreenshots() ? List.copyOf(shots.stream().map(Screenshots.Shot::path).toList()) : List.of(), language, String.join(" ", extra));
    }

    private static boolean looksLikeLink(String lower) {
        return lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("www.") || lower.startsWith("youtu.be/")
                || lower.startsWith("youtube.com/") || lower.startsWith("m.youtube.com/") || lower.startsWith("medal.tv/");
    }

    /** The site's language for a word like "english", "dutch" or "español", or null. "Other" only by its own name. */
    private static String language(ReportSite.Needs needs, String lower) {
        String word = plain(lower);
        String wanted = switch (word) {
            case "dutch" -> "nederlands";
            case "spanish" -> "espanol";
            default -> word;
        };
        if (wanted.equals("other")) {
            return null;
        }
        for (ReportSite.Choice choice : needs.languages()) {
            if (plain(choice.name()).equals(wanted)) {
                return choice.value();
            }
        }
        return null;
    }

    /** The game's own language when the site offers it, else "Other". */
    private static String defaultLanguage(ReportSite.Needs needs) {
        String code = Minecraft.getInstance().options.languageCode.toLowerCase(Locale.ROOT);
        String wanted = code.startsWith("nl") ? "nederlands" : code.startsWith("es") ? "espanol" : code.startsWith("en") ? "english" : "other";
        for (ReportSite.Choice choice : needs.languages()) {
            if (plain(choice.name()).equals(wanted)) {
                return choice.value();
            }
        }
        return needs.languages().getFirst().value();
    }

    private static String plain(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFD).replaceAll("\\p{M}", "").toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
    }

    private static String shortName(ReportSite.Offence offence) {
        String name = offence.name();
        int open = name.indexOf('('), close = name.lastIndexOf(')');
        return open >= 0 && close > open ? name.substring(open + 1, close) : name;
    }

    private static void preview(Prepared prepared) {
        ReportSite.Report report = prepared.report;
        ReportChat.say(ReportChat.text("Ready to report ").append(gold(String.join(", ", report.users()))).append(ReportChat.text(" for "))
                .append(gold(report.offence().name())).append(ReportChat.text(".")));
        MutableComponent evidence = Component.empty();
        if (!report.link().isEmpty()) {
            evidence.append(ReportChat.dim("Video: ")).append(ReportChat.text(report.link()));
            if (!report.time().isEmpty()) {
                evidence.append(ReportChat.dim(" at ")).append(ReportChat.text(report.time()));
            }
        }
        if (!report.screenshots().isEmpty()) {
            if (!report.link().isEmpty()) {
                evidence.append(ReportChat.dim(" · "));
            }
            List<String> names = new ArrayList<>();
            for (var path : report.screenshots()) {
                names.add(path.getFileName().toString().replaceFirst("(?i)\\.png$", ""));
            }
            evidence.append(ReportChat.dim(report.screenshots().size() == 1 ? "Screenshot: " : "Screenshots: ")).append(ReportChat.text(String.join(", ", names)));
        }
        if (report.language() != null && prepared.needs.takesLanguage()) {
            for (ReportSite.Choice choice : prepared.needs.languages()) {
                if (choice.value().equals(report.language())) {
                    evidence.append(ReportChat.dim(" · Language: ")).append(ReportChat.text(choice.name()));
                }
            }
        }
        ReportChat.say(evidence);
        if (!report.extra().isBlank()) {
            ReportChat.say(ReportChat.dim("Extra: ").append(ReportChat.text(report.extra())));
        }
        ReportChat.say(ReportChat.sendButton(prepared.id).append(Component.literal("  ")).append(ReportChat.cancelButton(prepared.id))
                .append(ReportChat.dim("  The site's check passed. Nothing is sent until you click Send.")));
    }

    private static MutableComponent gold(String text) {
        return Component.literal(text).withColor(ReportChat.GOLD);
    }

    // ------------------------------------------------------------------ sending

    static void send(long id) {
        Prepared prepared = pending;
        if (prepared == null || prepared.id != id) {
            ReportChat.problem(id < 0 || prepared == null ? "Nothing to send. Write the report with /" + NAME + " first." : "That report was replaced by a newer one.");
            return;
        }
        if (System.currentTimeMillis() - prepared.at > PENDING_FOR) {
            pending = null;
            ReportChat.problem("That report waited too long. Run the command again.");
            return;
        }
        if (working) {
            return;
        }
        pending = null;
        working = true;
        ReportChat.say(ReportChat.dim("Sending…"));
        ReportSite.get().send(prepared.page, prepared.needs, prepared.report).whenComplete((sent, error) -> {
            working = false;
            if (error != null) {
                if (ReportSite.signedOut(error)) {
                    afterSignIn = prepared.request;
                    ReportChat.problem(ReportSite.message(error));
                    askToSignIn();
                } else {
                    ReportChat.problem(ReportSite.message(error) + " Nothing was sent.");
                    pending = prepared;
                }
                return;
            }
            if (sent instanceof ReportSite.Sent.Refused refused) {
                for (String problem : refused.messages()) {
                    ReportChat.problem("The report site says: " + problem);
                }
                return;
            }
            String said = ((ReportSite.Sent.Done) sent).message();
            ReportChat.say(Component.literal("Report sent: ").withColor(ReportChat.GREEN)
                    .append(ReportChat.text(String.join(", ", prepared.report.users()) + " for " + prepared.report.offence().name() + ". "))
                    .append(said.isEmpty() ? Component.empty() : ReportChat.dim(said + " "))
                    .append(ReportChat.link("See your reports", ReportSite.YOUR_REPORTS)));
        });
    }

    static void cancel(long id) {
        if (pending != null && pending.id == id) {
            pending = null;
            ReportChat.say(ReportChat.dim("Report thrown away. Nothing was sent."));
        } else {
            ReportChat.problem("There's no report waiting.");
        }
    }

    // ------------------------------------------------------------------ Tab

    private static CompletableFuture<Suggestions> suggestPlayers(CommandContext<FabricClientCommandSource> context, SuggestionsBuilder builder) {
        String typed = builder.getRemaining();
        int comma = typed.lastIndexOf(',');
        String before = typed.substring(0, comma + 1), part = typed.substring(comma + 1).toLowerCase(Locale.ROOT);
        Set<String> already = new HashSet<>();
        for (String name : before.split(",")) {
            already.add(name.strip().toLowerCase(Locale.ROOT));
        }
        int shown = 0;
        for (RecentPlayers.Seen seen : RecentPlayers.list(part)) {
            if (already.contains(seen.name().toLowerCase(Locale.ROOT)) || !seen.name().toLowerCase(Locale.ROOT).startsWith(part) || shown++ >= 60) {
                continue;
            }
            builder.suggest(before + seen.name(), Component.literal(seen.online() ? "In the tab list" : "Seen " + ago(seen.at())));
        }
        return builder.buildFuture();
    }

    private static CompletableFuture<Suggestions> suggestOffences(CommandContext<FabricClientCommandSource> context, SuggestionsBuilder builder) {
        String typed = builder.getRemainingLowerCase();
        for (Offences.Entry entry : Offences.entries()) {
            if (entry.slug().startsWith(typed)) {
                builder.suggest(entry.slug(), Component.literal(entry.name()));
            } else if (!typed.isEmpty()) {
                for (String alias : entry.aliases()) {
                    if (alias.startsWith(typed)) {
                        builder.suggest(alias, Component.literal(entry.name()));
                        break;
                    }
                }
            }
        }
        return builder.buildFuture();
    }

    /** The last word of the evidence: "screenshot", or one of the recent screenshots by name. */
    private static CompletableFuture<Suggestions> suggestEvidence(CommandContext<FabricClientCommandSource> context, SuggestionsBuilder builder) {
        String remaining = builder.getRemaining();
        int space = remaining.lastIndexOf(' ');
        SuggestionsBuilder last = builder.createOffset(builder.getStart() + space + 1);
        String word = remaining.substring(space + 1).toLowerCase(Locale.ROOT);
        if ("screenshot".startsWith(word) && !word.isEmpty()) {
            last.suggest("screenshot", Component.literal("Your newest screenshot"));
        }
        int shown = 0;
        for (Screenshots.Shot shot : Screenshots.recent()) {
            if (shot.shortName().toLowerCase(Locale.ROOT).startsWith(word) && shown++ < 12) {
                last.suggest(shot.shortName(), Component.literal("Screenshot taken " + when(shot.taken())));
            }
        }
        return last.buildFuture();
    }

    private static String ago(long at) {
        long minutes = Math.max(0, (System.currentTimeMillis() - at) / 60_000L);
        return minutes < 1 ? "just now" : minutes < 60 ? minutes + " min ago" : minutes / 60 + " h ago";
    }

    private static String when(long at) {
        ZoneId zone = ZoneId.systemDefault();
        var time = Instant.ofEpochMilli(at).atZone(zone);
        LocalDate today = LocalDate.now(zone);
        String clock = time.format(DateTimeFormatter.ofPattern("HH:mm"));
        if (time.toLocalDate().equals(today)) {
            return "today " + clock;
        }
        if (time.toLocalDate().equals(today.minusDays(1))) {
            return "yesterday " + clock;
        }
        return time.format(DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)) + " " + clock;
    }

    /** One or more Minecraft names, comma-separated (Steve,Alex). */
    private static final class Names implements ArgumentType<String> {
        private static final SimpleCommandExceptionType NO_NAME = new SimpleCommandExceptionType(Component.literal("Expected a player's name"));

        @Override
        public String parse(StringReader reader) throws CommandSyntaxException {
            int start = reader.getCursor();
            while (reader.canRead() && (reader.peek() < 128 && Character.isLetterOrDigit(reader.peek()) || reader.peek() == '_' || reader.peek() == ',')) {
                reader.skip();
            }
            if (reader.getCursor() == start) {
                throw NO_NAME.createWithContext(reader);
            }
            return reader.getString().substring(start, reader.getCursor());
        }

        @Override
        public Collection<String> getExamples() {
            return List.of("Steve", "Steve,Alex");
        }
    }
}
