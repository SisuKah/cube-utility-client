package dev.cubeutilityclient.report;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.net.CookieHandler;
import java.net.URI;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The report site's and Passport's cookies, sent the way browsers send them.
 *
 * <p>Java's own CookieManager treats a cookie with Max-Age or Version=1 (Keycloak sets that) as an
 * RFC 2965 cookie and sends it back as {@code name="value";$Path="/"}, which neither site reads.
 * This jar keeps name, value, domain, path and expiry, and sends {@code name=value; …}.
 */
final class CookieJar extends CookieHandler {
    private record Cookie(String name, String value, String domain, boolean hostOnly, String path, long expires, boolean secure) {
        boolean expired(long now) {
            return this.expires > 0L && this.expires <= now;
        }

        boolean matches(String host, String requestPath, boolean https) {
            if (this.secure && !https) {
                return false;
            }
            boolean domain = this.hostOnly ? host.equals(this.domain) : host.equals(this.domain) || host.endsWith("." + this.domain);
            return domain && pathMatches(requestPath, this.path);
        }
    }

    private final List<Cookie> cookies = new ArrayList<>();
    /** Whether anything changed since the last {@link #changed()} call, so the saved copy can follow. */
    private boolean dirty;

    @Override
    public synchronized Map<String, List<String>> get(URI uri, Map<String, List<String>> requestHeaders) {
        String host = host(uri);
        if (host == null) {
            return Map.of();
        }
        long now = System.currentTimeMillis();
        String path = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
        boolean https = "https".equalsIgnoreCase(uri.getScheme());
        List<Cookie> sending = new ArrayList<>();
        for (Cookie cookie : this.cookies) {
            if (!cookie.expired(now) && cookie.matches(host, path, https)) {
                sending.add(cookie);
            }
        }
        if (sending.isEmpty()) {
            return Map.of();
        }
        sending.sort(Comparator.comparingInt((Cookie c) -> c.path.length()).reversed());
        StringBuilder header = new StringBuilder();
        for (Cookie cookie : sending) {
            if (!header.isEmpty()) {
                header.append("; ");
            }
            header.append(cookie.name).append('=').append(cookie.value);
        }
        return Map.of("Cookie", List.of(header.toString()));
    }

    @Override
    public synchronized void put(URI uri, Map<String, List<String>> responseHeaders) {
        String host = host(uri);
        if (host == null) {
            return;
        }
        for (Map.Entry<String, List<String>> entry : responseHeaders.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase("Set-Cookie")) {
                for (String header : entry.getValue()) {
                    this.accept(uri, host, header);
                }
            }
        }
    }

    private void accept(URI uri, String host, String header) {
        String[] parts = header.split(";");
        int eq = parts[0].indexOf('=');
        if (eq <= 0) {
            return;
        }
        String name = parts[0].substring(0, eq).trim(), value = parts[0].substring(eq + 1).trim();
        if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
            value = value.substring(1, value.length() - 1);
        }
        String domain = null, path = null;
        Long maxAge = null;
        long expires = 0L;
        boolean secure = false;
        for (int i = 1; i < parts.length; i++) {
            String part = parts[i].trim();
            int at = part.indexOf('=');
            String key = (at < 0 ? part : part.substring(0, at)).trim().toLowerCase(Locale.ROOT);
            String attribute = at < 0 ? "" : part.substring(at + 1).trim();
            switch (key) {
                case "domain" -> domain = attribute.toLowerCase(Locale.ROOT).replaceFirst("^\\.", "");
                case "path" -> path = attribute;
                case "max-age" -> {
                    try {
                        maxAge = Long.parseLong(attribute);
                    } catch (NumberFormatException ignored) {
                        // A broken Max-Age is ignored, as browsers do.
                    }
                }
                case "expires" -> expires = parseDate(attribute);
                case "secure" -> secure = true;
                default -> {
                }
            }
        }
        boolean hostOnly = domain == null || domain.isEmpty();
        if (hostOnly) {
            domain = host;
        } else if (!host.equals(domain) && !host.endsWith("." + domain)) {
            return; // A site may only set cookies for itself and its parent domains.
        }
        if (path == null || !path.startsWith("/")) {
            String requestPath = uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath();
            int slash = requestPath.lastIndexOf('/');
            path = slash <= 0 ? "/" : requestPath.substring(0, slash);
        }
        long now = System.currentTimeMillis();
        if (maxAge != null) {
            expires = maxAge <= 0 ? 1L : now + maxAge * 1000L;
        }
        Cookie cookie = new Cookie(name, value, domain, hostOnly, path, expires, secure);
        String d = domain, p = path;
        this.cookies.removeIf(c -> c.name.equals(name) && c.domain.equals(d) && c.path.equals(p));
        if (!cookie.expired(now)) {
            this.cookies.add(cookie);
        }
        this.dirty = true;
    }

    /** Whether a cookie with this name is set for this host (any path). */
    synchronized boolean has(String host, String name) {
        long now = System.currentTimeMillis();
        for (Cookie cookie : this.cookies) {
            if (cookie.name.equals(name) && !cookie.expired(now) && (host.equals(cookie.domain) || host.endsWith("." + cookie.domain))) {
                return true;
            }
        }
        return false;
    }

    /** A cookie's value for this host (any path), or null. */
    synchronized String value(String host, String name) {
        long now = System.currentTimeMillis();
        for (Cookie cookie : this.cookies) {
            if (cookie.name.equals(name) && !cookie.expired(now) && (host.equals(cookie.domain) || host.endsWith("." + cookie.domain))) {
                return cookie.value;
            }
        }
        return null;
    }

    synchronized void clear() {
        this.dirty = !this.cookies.isEmpty() || this.dirty;
        this.cookies.clear();
    }

    synchronized boolean isEmpty() {
        return this.cookies.isEmpty();
    }

    /** Whether cookies changed since the last call. */
    synchronized boolean changed() {
        boolean was = this.dirty;
        this.dirty = false;
        return was;
    }

    /** Every cookie still valid, for the saved sign-in. */
    synchronized JsonArray toJson() {
        long now = System.currentTimeMillis();
        JsonArray array = new JsonArray();
        for (Cookie cookie : this.cookies) {
            if (cookie.expired(now)) {
                continue;
            }
            JsonObject json = new JsonObject();
            json.addProperty("name", cookie.name);
            json.addProperty("value", cookie.value);
            json.addProperty("domain", cookie.domain);
            json.addProperty("hostOnly", cookie.hostOnly);
            json.addProperty("path", cookie.path);
            json.addProperty("expires", cookie.expires);
            json.addProperty("secure", cookie.secure);
            array.add(json);
        }
        return array;
    }

    /** Takes back a saved sign-in's cookies, leaving out any that expired meanwhile. */
    synchronized void fromJson(JsonArray array) {
        long now = System.currentTimeMillis();
        this.cookies.clear();
        for (JsonElement element : array) {
            JsonObject json = element.getAsJsonObject();
            Cookie cookie = new Cookie(json.get("name").getAsString(), json.get("value").getAsString(), json.get("domain").getAsString(),
                    json.get("hostOnly").getAsBoolean(), json.get("path").getAsString(), json.get("expires").getAsLong(), json.get("secure").getAsBoolean());
            if (!cookie.expired(now)) {
                this.cookies.add(cookie);
            }
        }
        this.dirty = false;
    }

    private static String host(URI uri) {
        return uri.getHost() == null ? null : uri.getHost().toLowerCase(Locale.ROOT);
    }

    /** RFC 6265's path-match: the same path, or one below it. */
    private static boolean pathMatches(String requestPath, String cookiePath) {
        if (requestPath.equals(cookiePath)) {
            return true;
        }
        if (!requestPath.startsWith(cookiePath)) {
            return false;
        }
        return cookiePath.endsWith("/") || requestPath.charAt(cookiePath.length()) == '/';
    }

    private static long parseDate(String text) {
        // Browsers accept "Sun, 20 Dec 2026 19:43:12 GMT" and the dashed "Sun, 20-Dec-2026 19:43:12 GMT".
        String normal = text.trim().replaceAll("(\\d{1,2})-([A-Za-z]{3})-(\\d{2,4})", "$1 $2 $3");
        try {
            return ZonedDateTime.parse(normal, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli();
        } catch (DateTimeParseException error) {
            return 0L;
        }
    }
}
