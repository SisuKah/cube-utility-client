package dev.cubeutilityclient.report;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Just enough HTML reading for two server-rendered sites, Passport's Keycloak pages and the
 * Laravel report site: their forms (fields, choices, where they post) and plain text. Both sites
 * write tidy markup, so tags are found with patterns instead of a full parser.
 */
final class Html {
    private static final Pattern FORM = Pattern.compile("<form\\b([^>]*)>(.*?)</form>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern INPUT = Pattern.compile("<input\\b([^>]*)/?>", Pattern.CASE_INSENSITIVE);
    private static final Pattern SELECT = Pattern.compile("<select\\b([^>]*)>(.*?)</select>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern OPTION = Pattern.compile("<option\\b([^>]*)>(.*?)(?=</option>|<option\\b|$)", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern OPTGROUP = Pattern.compile("<optgroup\\b([^>]*)>(.*?)</optgroup>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern TEXTAREA = Pattern.compile("<textarea\\b([^>]*)>(.*?)</textarea>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern ATTRIBUTE = Pattern.compile("([a-zA-Z_:][-a-zA-Z0-9_:.]*)\\s*(?:=\\s*(\"[^\"]*\"|'[^']*'|[^\\s\"'>]+))?");
    private static final Pattern TAG = Pattern.compile("<[^>]*>");
    private static final Pattern ENTITY = Pattern.compile("&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);");

    private Html() {
    }

    /** A field of a form: an input, a select or a textarea, with its own attributes. */
    record Field(String tag, String name, String type, String value, boolean checked, String attributes, List<Option> options) {
        String attr(String attribute) {
            return Html.attr(this.attributes, attribute);
        }

        boolean has(String attribute) {
            return Html.has(this.attributes, attribute);
        }
    }

    /** A choice in a select; {@code group} is its optgroup's label, or empty. */
    record Option(String value, String text, boolean selected, boolean disabled, String group, String attributes) {
        String attr(String attribute) {
            return Html.attr(this.attributes, attribute);
        }

        /** Whether the option has a value of its own (placeholders like "Please select…" don't). */
        boolean hasValue() {
            return Html.has(this.attributes, "value");
        }
    }

    /** A form: where and how it posts, its own attributes and every field inside it. */
    record Form(String action, String method, String attributes, String inner, List<Field> fields) {
        String attr(String attribute) {
            return Html.attr(this.attributes, attribute);
        }

        String id() {
            return this.attr("id");
        }

        /** The first field with this name, or null. */
        Field field(String name) {
            for (Field field : this.fields) {
                if (name.equals(field.name())) {
                    return field;
                }
            }
            return null;
        }

        boolean hasField(String name) {
            return this.field(name) != null;
        }
    }

    /** Every form on a page; actions are made absolute against the page's address. */
    static List<Form> forms(String html, URI page) {
        List<Form> forms = new ArrayList<>();
        Matcher m = FORM.matcher(html);
        while (m.find()) {
            String attributes = m.group(1), inner = m.group(2);
            String action = attr(attributes, "action");
            URI target = action == null || action.isBlank() ? page : page.resolve(action.trim());
            String method = attr(attributes, "method");
            forms.add(new Form(target.toString(), method == null ? "get" : method.toLowerCase(Locale.ROOT), attributes, inner, fields(inner)));
        }
        return forms;
    }

    /** The form with this id, or null. */
    static Form form(List<Form> forms, String id) {
        for (Form form : forms) {
            if (id.equals(form.id())) {
                return form;
            }
        }
        return null;
    }

    /** The fields in a piece of a page, in the order they appear. */
    static List<Field> fields(String inner) {
        record Found(int at, Field field) {
        }
        List<Found> found = new ArrayList<>();
        Matcher m = INPUT.matcher(inner);
        while (m.find()) {
            String a = m.group(1);
            String type = attr(a, "type");
            found.add(new Found(m.start(), new Field("input", nameOf(a), type == null ? "text" : type.toLowerCase(Locale.ROOT), valueOf(a), has(a, "checked"), a, List.of())));
        }
        m = SELECT.matcher(inner);
        while (m.find()) {
            String a = m.group(1);
            List<Option> options = options(m.group(2));
            String value = "";
            for (Option option : options) {
                if (option.selected()) {
                    value = option.value();
                }
            }
            if (value.isEmpty() && !options.isEmpty() && !has(a, "multiple")) {
                value = options.getFirst().value();
            }
            found.add(new Found(m.start(), new Field("select", nameOf(a), has(a, "multiple") ? "select-multiple" : "select", value, false, a, options)));
        }
        m = TEXTAREA.matcher(inner);
        while (m.find()) {
            String a = m.group(1);
            found.add(new Found(m.start(), new Field("textarea", nameOf(a), "textarea", decode(m.group(2)), false, a, List.of())));
        }
        found.sort((x, y) -> Integer.compare(x.at, y.at));
        List<Field> fields = new ArrayList<>(found.size());
        for (Found f : found) {
            fields.add(f.field);
        }
        return fields;
    }

    /** A select's choices in the page's order; those inside an optgroup carry its label. */
    private static List<Option> options(String inner) {
        List<Option> options = new ArrayList<>();
        Matcher g = OPTGROUP.matcher(inner);
        int at = 0;
        while (g.find()) {
            addOptions(options, inner.substring(at, g.start()), "");
            String label = attr(g.group(1), "label");
            addOptions(options, g.group(2), label == null ? "" : label.trim());
            at = g.end();
        }
        addOptions(options, inner.substring(at), "");
        return options;
    }

    private static void addOptions(List<Option> into, String inner, String group) {
        Matcher m = OPTION.matcher(inner);
        while (m.find()) {
            String a = m.group(1);
            String text = text(m.group(2));
            String value = attr(a, "value");
            into.add(new Option(value == null ? text : value, text, has(a, "selected"), has(a, "disabled"), group, a));
        }
    }

    private static String nameOf(String attributes) {
        String name = attr(attributes, "name");
        return name == null ? "" : name;
    }

    private static String valueOf(String attributes) {
        String value = attr(attributes, "value");
        return value == null ? "" : value;
    }

    /** An attribute's value (entities decoded), or null when the tag doesn't have it. */
    static String attr(String attributes, String name) {
        if (attributes == null) {
            return null;
        }
        Matcher m = ATTRIBUTE.matcher(attributes);
        while (m.find()) {
            if (m.group(1).equalsIgnoreCase(name)) {
                String raw = m.group(2);
                if (raw == null) {
                    return "";
                }
                if (raw.length() >= 2 && (raw.charAt(0) == '"' || raw.charAt(0) == '\'')) {
                    raw = raw.substring(1, raw.length() - 1);
                }
                return decode(raw);
            }
        }
        return null;
    }

    static boolean has(String attributes, String name) {
        return attr(attributes, name) != null;
    }

    /** Text without tags, entities decoded and spaces collapsed. */
    static String text(String html) {
        if (html == null) {
            return "";
        }
        String noScripts = html.replaceAll("(?is)<(script|style)\\b.*?</\\1>", " ");
        String spaced = noScripts.replaceAll("(?i)<br\\s*/?>|</(p|div|li|h[1-6]|tr)>", "\n");
        String text = decode(TAG.matcher(spaced).replaceAll(" "));
        return text.replace('\u00A0', ' ').replaceAll("[ \\t\\x0B\\f\\r]+", " ").replaceAll(" ?\n ?", "\n").replaceAll("\n{2,}", "\n").trim();
    }

    /**
     * The text of the first element whose opening tag matches {@code openTag} (a pattern starting
     * with the tag's name, like {@code div[^>]*class="alert}), up to its closing tag, or null.
     */
    static String textOf(String html, String openTag) {
        String name = openTag.replaceFirst("^([a-zA-Z0-9]+).*$", "$1");
        Matcher m = Pattern.compile("<(" + openTag + ")[^>]*>(.*?)</\\s*" + name + "\\s*>", Pattern.CASE_INSENSITIVE | Pattern.DOTALL).matcher(html);
        if (!m.find()) {
            return null;
        }
        String text = text(m.group(2));
        return text.isEmpty() ? null : text;
    }

    static String decode(String text) {
        if (text == null || text.indexOf('&') < 0) {
            return text;
        }
        Matcher m = ENTITY.matcher(text);
        StringBuilder out = new StringBuilder(text.length());
        while (m.find()) {
            String e = m.group(1);
            String r;
            try {
                if (e.startsWith("#x") || e.startsWith("#X")) {
                    r = new String(Character.toChars(Integer.parseInt(e.substring(2), 16)));
                } else if (e.startsWith("#")) {
                    r = new String(Character.toChars(Integer.parseInt(e.substring(1))));
                } else {
                    r = switch (e) {
                        case "amp" -> "&";
                        case "ntilde" -> "ñ";
                        case "Ntilde" -> "Ñ";
                        case "aacute" -> "á";
                        case "eacute" -> "é";
                        case "iacute" -> "í";
                        case "oacute" -> "ó";
                        case "uacute" -> "ú";
                        case "Eacute" -> "É";
                        case "agrave" -> "à";
                        case "egrave" -> "è";
                        case "auml" -> "ä";
                        case "ouml" -> "ö";
                        case "uuml" -> "ü";
                        case "Auml" -> "Ä";
                        case "Ouml" -> "Ö";
                        case "Uuml" -> "Ü";
                        case "ccedil" -> "ç";
                        case "szlig" -> "ß";
                        case "times" -> "×";
                        case "bull" -> "•";
                        case "copy" -> "©";
                        case "lt" -> "<";
                        case "gt" -> ">";
                        case "quot" -> "\"";
                        case "apos" -> "'";
                        case "nbsp" -> "\u00A0";
                        case "hellip" -> "…";
                        case "ndash" -> "–";
                        case "mdash" -> "—";
                        case "rsquo" -> "’";
                        case "lsquo" -> "‘";
                        case "rdquo" -> "”";
                        case "ldquo" -> "“";
                        default -> m.group(0);
                    };
                }
            } catch (IllegalArgumentException bad) {
                r = m.group(0);
            }
            m.appendReplacement(out, Matcher.quoteReplacement(r));
        }
        m.appendTail(out);
        return out.toString();
    }
}
