package dev.cubeutilityclient.report;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Short names for the report site's offences, to type and Tab through in /sitereport:
 * "Use of illegal modifications (Kill Aura)" is {@code killaura}, "Inappropriate Messages" is
 * {@code messages} (or {@code swearing}). They're made from the site's own names, so an offence
 * the site adds later gets one too; a few extra words that players use are added by hand.
 */
final class Offences {
    /** The site's list in December 2026, for Tab before the game has read the live one. */
    private static final List<String> KNOWN = List.of(
            "Inappropriate Username", "Inappropriate Skin",
            "Use of illegal modifications (Anti Knockback)", "Use of illegal modifications (Autoclick)", "Use of illegal modifications (Automessages)",
            "Use of illegal modifications (Fly)", "Use of illegal modifications (Hitbox)", "Use of illegal modifications (Kill Aura)",
            "Use of illegal modifications (Reach)", "Use of illegal modifications (Speed / Bunnyhop)",
            "Use of illegal modifications (Others: Auto Armor, Auto Loot, Scaffold, X-Ray)",
            "Teaming / Cross-Teaming", "Trolling", "Camping", "Bug Abuse", "Multi-Accounting / Bypassing",
            "Inappropriate Messages", "Hate Speech", "Threats", "Chat Trolling", "Spamming", "Impersonation", "Scamming", "Advertising",
            "Labymod Voice Chat");
    private static final Pattern PARENTHESES = Pattern.compile("\\(([^)]*)\\)");
    /** Better first names than the made-up ones, where those read badly. */
    private static final Map<String, String> RENAMED = Map.of("others", "othercheats", "labymodvoicechat", "voicechat");
    /** Words players use for an offence, besides its own name. */
    private static final Map<String, List<String>> EXTRA = Map.of(
            "messages", List.of("swearing", "toxicity"),
            "antiknockback", List.of("antikb", "velocity"),
            "othercheats", List.of("hacks", "cheats"),
            "multiaccounting", List.of("alts"),
            "spamming", List.of("spam"),
            "scamming", List.of("scam"),
            "advertising", List.of("ads"),
            "bugabuse", List.of("bug", "exploiting"),
            "voicechat", List.of("labymod"));

    /** An offence's short name, the other words it answers to, and the site's name for it. */
    record Entry(String slug, List<String> aliases, String name) {
        boolean answersTo(String typed) {
            return this.slug.equals(typed) || this.aliases.contains(typed);
        }
    }

    private static volatile List<String> live;

    private Offences() {
    }

    /** Remembers the site's current list, so Tab offers exactly that. */
    static void remember(List<ReportSite.Offence> offences) {
        List<String> names = new ArrayList<>();
        for (ReportSite.Offence offence : offences) {
            names.add(offence.name());
        }
        live = List.copyOf(names);
    }

    static List<Entry> entries() {
        List<String> names = live != null ? live : KNOWN;
        List<Entry> entries = new ArrayList<>(names.size());
        Set<String> taken = new LinkedHashSet<>();
        for (String name : names) {
            String slug = slug(name);
            if (!taken.add(slug)) {
                slug = slug + entries.size();
                taken.add(slug);
            }
            entries.add(new Entry(slug, aliases(name, slug), name));
        }
        return entries;
    }

    /** The offence the player typed (its short name, another word for it, or its number), or null. */
    static ReportSite.Offence match(List<ReportSite.Offence> offences, String typed) {
        String wanted = typed.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
        for (ReportSite.Offence offence : offences) {
            if (offence.value().equals(wanted)) {
                return offence;
            }
        }
        for (ReportSite.Offence offence : offences) {
            String slug = slug(offence.name());
            if (slug.equals(wanted) || aliases(offence.name(), slug).contains(wanted)) {
                return offence;
            }
        }
        return null;
    }

    /** "Use of illegal modifications (Kill Aura)" → killaura, "Inappropriate Messages" → messages. */
    static String slug(String name) {
        Matcher inside = PARENTHESES.matcher(name);
        String base = inside.find() ? inside.group(1) : name;
        base = base.split("[/:]")[0].replaceAll("(?i)\\binappropriate\\b", "");
        String slug = squash(base);
        if (slug.isEmpty()) {
            slug = squash(name);
        }
        return RENAMED.getOrDefault(slug, slug);
    }

    /** "Speed / Bunnyhop" also answers to bunnyhop, "Others: Auto Armor, Scaffold" to autoarmor and scaffold. */
    private static List<String> aliases(String name, String slug) {
        Set<String> words = new LinkedHashSet<>();
        Matcher inside = PARENTHESES.matcher(name);
        String part = inside.find() ? inside.group(1) : name;
        for (String piece : part.replaceFirst("^[^:]*:", "").split("[/,]")) {
            String word = squash(piece.replaceAll("(?i)\\binappropriate\\b", ""));
            if (!word.isEmpty()) {
                words.add(word);
            }
        }
        words.addAll(EXTRA.getOrDefault(slug, List.of()));
        words.remove(slug);
        return List.copyOf(words);
    }

    private static String squash(String text) {
        return text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }
}
