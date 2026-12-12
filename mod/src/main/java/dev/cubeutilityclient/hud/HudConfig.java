package dev.cubeutilityclient.hud;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonParseException;
import dev.cubeutilityclient.CubeUtilityClient;
import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.LinkedHashMap;
import java.util.Map;
import net.fabricmc.loader.api.FabricLoader;

/**
 * Where the player put each HUD part, in config/cubeutilityclient/hud.json. A part that isn't
 * listed sits where its mod draws it, at its own size. Cube Utility's widgets aren't here: they
 * keep their places in Cube Utility's own settings, so its own Edit HUD agrees.
 */
final class HudConfig {
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().create();
    private static final Path FILE = FabricLoader.getInstance().getConfigDir().resolve(CubeUtilityClient.ID).resolve("hud.json");

    /** One part, as the player left it. */
    static final class Placement {
        /** Null while the part sits where its mod puts it. */
        String anchor;
        /** From the anchor to the part's matching point (corner, edge middle or centre), in GUI units. */
        float x, y;
        float scale = 1f;
        boolean hidden;

        Anchor anchor() {
            return this.anchor == null ? null : Anchor.named(this.anchor, null);
        }

        boolean isDefault() {
            return this.anchor == null && Math.abs(this.scale - 1f) < 0.001f && !this.hidden;
        }
    }

    Map<String, Placement> parts = new LinkedHashMap<>();
    /** Where and how big each part was when last seen, unmoved, so the editor can show it when it's away. */
    Map<String, float[]> seen = new LinkedHashMap<>();

    static HudConfig load() {
        try (Reader reader = Files.newBufferedReader(FILE, StandardCharsets.UTF_8)) {
            HudConfig config = GSON.fromJson(reader, HudConfig.class);
            if (config != null) {
                if (config.parts == null) {
                    config.parts = new LinkedHashMap<>();
                }
                if (config.seen == null) {
                    config.seen = new LinkedHashMap<>();
                }
                config.parts.values().removeIf(placement -> placement == null);
                config.seen.values().removeIf(rect -> rect == null || rect.length != 4);
                return config;
            }
        } catch (NoSuchFileException missing) {
            // Nothing moved yet.
        } catch (IOException | JsonParseException error) {
            CubeUtilityClient.LOGGER.warn("Couldn't read {}; the HUD starts where the mods put it", FILE, error);
        }
        return new HudConfig();
    }

    /** Written next to the file first and then moved over it, so a crash never leaves half a file. */
    void save() {
        this.parts.values().removeIf(Placement::isDefault);
        try {
            Files.createDirectories(FILE.getParent());
            Path temp = FILE.resolveSibling(FILE.getFileName() + ".tmp");
            try (Writer writer = Files.newBufferedWriter(temp, StandardCharsets.UTF_8)) {
                GSON.toJson(this, writer);
            }
            Files.move(temp, FILE, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException error) {
            CubeUtilityClient.LOGGER.warn("Couldn't save {}", FILE, error);
        }
    }
}
