package dev.cubeutilityclient.lobby;

import java.util.Locale;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.network.chat.Component;
import net.minecraft.world.scores.DisplaySlot;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.PlayerScoreEntry;
import net.minecraft.world.scores.PlayerTeam;
import net.minecraft.world.scores.Scoreboard;

/**
 * Faster CubeCraft lobbies: in the main lobby, floating decorations (item, block and text display
 * entities: cosmetics, holograms, leaderboards) further than {@link #DISTANCE} blocks away are not
 * drawn. They are about half of every lobby frame; measured on 2026-12-07 this took a full lobby
 * from 215 to 270 FPS. In games and waiting lobbies everything is drawn as usual.
 *
 * <p>The main lobby is recognised by its sidebar, which has a "Lobby: EU #9" line. Games don't.
 */
public final class LobbyDecorations {
    /** Display entities beyond this many blocks are skipped in the main lobby. */
    public static final int DISTANCE = 16;
    private static final double MAX_SQR = (double) DISTANCE * DISTANCE;
    /** Ticks between sidebar checks: a second is quick enough after a lobby loads. */
    private static final int CHECK_EVERY = 20;

    private static volatile boolean inLobby;
    private static int countdown;

    private LobbyDecorations() {
    }

    /** True when a display entity this far away (squared blocks) should not be drawn. */
    public static boolean hide(double sqrDistance) {
        return inLobby && sqrDistance > MAX_SQR;
    }

    public static boolean inLobby() {
        return inLobby;
    }

    public static void tick(Minecraft minecraft) {
        if (minecraft.level == null) {
            inLobby = false;
            countdown = 0;
            return;
        }
        if (--countdown > 0) {
            return;
        }
        countdown = CHECK_EVERY;
        inLobby = onCubeCraft(minecraft) && sidebarHasLobbyLine(minecraft.level.getScoreboard());
    }

    private static boolean onCubeCraft(Minecraft minecraft) {
        ServerData server = minecraft.getCurrentServer();
        if (server == null || server.ip == null) {
            return false;
        }
        String host = server.ip.toLowerCase(Locale.ROOT);
        int colon = host.lastIndexOf(':');
        if (colon > 0) {
            host = host.substring(0, colon);
        }
        return host.equals("cubecraft.net") || host.endsWith(".cubecraft.net");
    }

    static boolean sidebarHasLobbyLine(Scoreboard scoreboard) {
        Objective sidebar = scoreboard.getDisplayObjective(DisplaySlot.SIDEBAR);
        if (sidebar == null) {
            return false;
        }
        for (PlayerScoreEntry entry : scoreboard.listPlayerScores(sidebar)) {
            if (entry.isHidden()) {
                continue;
            }
            Component line = entry.display() != null
                    ? entry.display()
                    : PlayerTeam.formatNameForTeam(scoreboard.getPlayersTeam(entry.owner()), entry.ownerName());
            if (isLobbyLine(line.getString())) {
                return true;
            }
        }
        return false;
    }

    /** "Lobby: EU #9" (colour codes and spacing aside). */
    static boolean isLobbyLine(String text) {
        String plain = text.replaceAll("§.", "").strip();
        return plain.regionMatches(true, 0, "Lobby:", 0, 6);
    }
}
