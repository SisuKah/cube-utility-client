package dev.cubeutilityclient.report;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.sun.jna.Platform;
import com.sun.jna.platform.win32.Crypt32Util;
import dev.cubeutilityclient.CubeUtilityClient;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import net.fabricmc.loader.api.FabricLoader;

/**
 * Keeps the player signed in to the report site between games: the sites' cookies (never the
 * password), encrypted with Windows' own data protection for this Windows account, in
 * config/cubeutilityclient/reports-sign-in.bin. Another Windows account or another PC can't read
 * it. Off Windows nothing is kept, and the player signs in again each time the game starts.
 */
final class SavedSignIn {
    private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve(CubeUtilityClient.ID).resolve("reports-sign-in.bin");

    private SavedSignIn() {
    }

    static boolean possible() {
        return Platform.isWindows();
    }

    /** Puts the saved cookies (and the account name) back; null when there's nothing usable. */
    static String load(CookieJar jar) {
        if (!possible() || !Files.isRegularFile(FILE)) {
            return null;
        }
        try {
            byte[] plain = Crypt32Util.cryptUnprotectData(Files.readAllBytes(FILE));
            JsonObject json = JsonParser.parseString(new String(plain, StandardCharsets.UTF_8)).getAsJsonObject();
            jar.fromJson(json.getAsJsonArray("cookies"));
            return json.has("account") ? json.get("account").getAsString() : "";
        } catch (Throwable error) {
            CubeUtilityClient.LOGGER.warn("The saved report site sign-in couldn't be read; signing in again", error);
            clear();
            return null;
        }
    }

    static void save(CookieJar jar, String account) {
        if (!possible()) {
            return;
        }
        JsonObject json = new JsonObject();
        json.addProperty("account", account == null ? "" : account);
        JsonArray cookies = jar.toJson();
        json.add("cookies", cookies);
        try {
            byte[] sealed = Crypt32Util.cryptProtectData(json.toString().getBytes(StandardCharsets.UTF_8));
            Files.createDirectories(FILE.getParent());
            Path temp = FILE.resolveSibling(FILE.getFileName() + ".tmp");
            Files.write(temp, sealed);
            try {
                Files.move(temp, FILE, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException notAtomic) {
                Files.move(temp, FILE, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Throwable error) {
            CubeUtilityClient.LOGGER.warn("Couldn't keep the report site sign-in", error);
        }
    }

    static void clear() {
        try {
            Files.deleteIfExists(FILE);
        } catch (IOException error) {
            CubeUtilityClient.LOGGER.warn("Couldn't remove the saved report site sign-in", error);
        }
    }
}
