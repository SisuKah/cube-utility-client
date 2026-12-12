package dev.cubeutilityclient.background;

import com.mojang.blaze3d.platform.DisplayData;
import com.mojang.blaze3d.platform.Window;
import net.minecraft.client.Minecraft;

/**
 * Players who play in full screen get a game ready in the background too: it loads in a hidden
 * window of the usual size, which can't take over the screen, and goes full screen when PLAY
 * shows it. The full screen setting itself stays on the whole time. The launcher only starts a
 * full screen player's game in the background when the installed mod has this class.
 */
public final class FullscreenLater {
    private static volatile boolean pending;

    private FullscreenLater() {
    }

    /** The game window's mode: windowed while it's hidden (render thread, before the window exists). */
    public static DisplayData windowedWhileHidden(DisplayData display) {
        if (!LauncherLink.ENABLED || LauncherLink.showRequested || !display.isFullscreen()) {
            return display;
        }
        pending = true;
        return display.withFullscreen(false);
    }

    /** The window has been shown for PLAY: full screen now, if the player still wants it (render thread). */
    static void enter() {
        if (!pending) {
            return;
        }
        pending = false;
        Minecraft minecraft = Minecraft.getInstance();
        Window window = minecraft.getWindow();
        if (window != null && minecraft.options.fullscreen().get()) {
            window.setFullscreen(true);
            window.updateFullscreenIfChanged();
        }
    }
}
