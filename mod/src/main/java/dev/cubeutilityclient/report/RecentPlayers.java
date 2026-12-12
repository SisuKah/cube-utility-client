package dev.cubeutilityclient.report;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.client.multiplayer.PlayerInfo;

/**
 * The players in the tab list now and lately, so the report screen can offer the name of whoever
 * broke the rules, even after the game ended and they left. Only kept in memory while the game
 * runs; nothing is saved or sent anywhere.
 */
public final class RecentPlayers {
    /** A real Minecraft name: servers put decorations in the tab list under names that aren't. */
    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9_]{3,16}");
    private static final long KEEP = Duration.ofHours(3).toMillis();
    private static final int MOST = 400;

    /** A player and when they were last in the tab list. */
    public record Seen(String name, long at, boolean online) {
    }

    private static final Map<String, Seen> SEEN = new HashMap<>();
    private static int ticks;

    private RecentPlayers() {
    }

    /** Once a second: who's in the tab list. */
    public static void tick(Minecraft minecraft) {
        if (++ticks % 20 != 0) {
            return;
        }
        ClientPacketListener connection = minecraft.getConnection();
        if (connection == null || minecraft.player == null) {
            return;
        }
        String me = minecraft.getUser().getName();
        long now = System.currentTimeMillis();
        for (PlayerInfo info : connection.getListedOnlinePlayers()) {
            String name = info.getProfile().name();
            if (name != null && NAME.matcher(name).matches() && !name.equalsIgnoreCase(me)) {
                SEEN.put(name.toLowerCase(Locale.ROOT), new Seen(name, now, true));
            }
        }
        if (SEEN.size() > MOST || ticks % 1200 == 0) {
            SEEN.values().removeIf(seen -> now - seen.at > KEEP);
            if (SEEN.size() > MOST) {
                List<Seen> oldest = new ArrayList<>(SEEN.values());
                oldest.sort(Comparator.comparingLong(Seen::at));
                for (int i = 0; i < oldest.size() - MOST; i++) {
                    SEEN.remove(oldest.get(i).name.toLowerCase(Locale.ROOT));
                }
            }
        }
    }

    /**
     * Everyone in the tab list right now (by name), then those seen in the last three hours, most
     * recent first. {@code filter} keeps names containing it.
     */
    public static List<Seen> list(String filter) {
        Minecraft minecraft = Minecraft.getInstance();
        String me = minecraft.getUser().getName();
        String wanted = filter == null ? "" : filter.strip().toLowerCase(Locale.ROOT);
        Set<String> online = new HashSet<>();
        List<Seen> now = new ArrayList<>();
        ClientPacketListener connection = minecraft.getConnection();
        if (connection != null) {
            for (PlayerInfo info : connection.getListedOnlinePlayers()) {
                String name = info.getProfile().name();
                if (name != null && NAME.matcher(name).matches() && !name.equalsIgnoreCase(me) && online.add(name.toLowerCase(Locale.ROOT))
                        && name.toLowerCase(Locale.ROOT).contains(wanted)) {
                    now.add(new Seen(name, System.currentTimeMillis(), true));
                }
            }
        }
        now.sort(Comparator.comparing(seen -> seen.name.toLowerCase(Locale.ROOT)));
        long cutoff = System.currentTimeMillis() - KEEP;
        List<Seen> earlier = new ArrayList<>();
        for (Seen seen : SEEN.values()) {
            String key = seen.name.toLowerCase(Locale.ROOT);
            if (!online.contains(key) && seen.at >= cutoff && key.contains(wanted)) {
                earlier.add(new Seen(seen.name, seen.at, false));
            }
        }
        earlier.sort(Comparator.comparingLong(Seen::at).reversed());
        now.addAll(earlier);
        return now;
    }

    public static boolean validName(String name) {
        return name != null && NAME.matcher(name).matches();
    }
}
