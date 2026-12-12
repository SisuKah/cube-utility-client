package dev.cubeutilityclient.report;

import dev.cubeutilityclient.CubeUtilityClient;
import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import net.minecraft.client.Minecraft;

/**
 * The game's screenshots (the screenshots folder, F2), newest first. CubeCraft's report rules
 * refuse evidence older than 14 days, so older ones aren't offered.
 */
public final class Screenshots {
    public static final long MAX_AGE = Duration.ofDays(14).toMillis();
    private static final int MOST = 60;

    /** A screenshot file and when it was taken. */
    public record Shot(Path path, long taken) {
        public String name() {
            return this.path.getFileName().toString();
        }

        /** The name without ".png", as players type it. */
        public String shortName() {
            String name = this.name();
            return name.toLowerCase(Locale.ROOT).endsWith(".png") ? name.substring(0, name.length() - 4) : name;
        }
    }

    private Screenshots() {
    }

    public static Path folder() {
        return Minecraft.getInstance().gameDirectory.toPath().resolve("screenshots");
    }

    /** Screenshots from the last 14 days, newest first. */
    public static List<Shot> recent() {
        Path folder = folder();
        List<Shot> shots = new ArrayList<>();
        if (!Files.isDirectory(folder)) {
            return shots;
        }
        long cutoff = System.currentTimeMillis() - MAX_AGE;
        try (DirectoryStream<Path> files = Files.newDirectoryStream(folder, "*.png")) {
            for (Path file : files) {
                try {
                    long taken = Files.getLastModifiedTime(file).toMillis();
                    if (taken >= cutoff && Files.isRegularFile(file)) {
                        shots.add(new Shot(file, taken));
                    }
                } catch (IOException ignored) {
                    // A file that vanished meanwhile.
                }
            }
        } catch (IOException error) {
            CubeUtilityClient.LOGGER.warn("Couldn't list the screenshots folder", error);
        }
        shots.sort(Comparator.comparingLong(Shot::taken).reversed());
        return shots.size() > MOST ? new ArrayList<>(shots.subList(0, MOST)) : shots;
    }

    /** The newest screenshot taken in the last {@code millis}, or null. */
    public static Shot newestWithin(long millis) {
        List<Shot> shots = recent();
        return !shots.isEmpty() && System.currentTimeMillis() - shots.getFirst().taken() <= millis ? shots.getFirst() : null;
    }

    /**
     * A screenshot by its file name (with or without .png): only a plain name inside the
     * screenshots folder counts, so nothing can point the report at any other file.
     */
    public static Shot byName(String name) {
        if (name == null || name.isBlank() || name.contains("/") || name.contains("\\") || name.contains("..") || name.contains(":")) {
            return null;
        }
        String file = name.toLowerCase(Locale.ROOT).endsWith(".png") ? name : name + ".png";
        Path folder = folder().toAbsolutePath().normalize();
        Path path = folder.resolve(file).normalize();
        if (!folder.equals(path.getParent()) || !Files.isRegularFile(path)) {
            return null;
        }
        try {
            return new Shot(path, Files.getLastModifiedTime(path).toMillis());
        } catch (IOException error) {
            return null;
        }
    }

    public static boolean tooOld(Shot shot) {
        return System.currentTimeMillis() - shot.taken() > MAX_AGE;
    }
}
