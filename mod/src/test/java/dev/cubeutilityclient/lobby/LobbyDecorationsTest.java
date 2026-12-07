package dev.cubeutilityclient.lobby;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class LobbyDecorationsTest {
    @Test
    public void recognisesTheMainLobbyLine() {
        assertTrue(LobbyDecorations.isLobbyLine("Lobby: EU #9"));
        assertTrue(LobbyDecorations.isLobbyLine("§bLobby: §fEU #1"));
        assertTrue(LobbyDecorations.isLobbyLine("  lobby: NA #3 "));
    }

    @Test
    public void ignoresGameSidebars() {
        assertFalse(LobbyDecorations.isLobbyLine("Map: Under da Sea"));
        assertFalse(LobbyDecorations.isLobbyLine("Players: 1,285"));
        assertFalse(LobbyDecorations.isLobbyLine("Lobby"));
        assertFalse(LobbyDecorations.isLobbyLine(""));
    }
}
