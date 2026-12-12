package dev.cubeutilityclient.report;

import dev.cubeutilityclient.CubeUtilityClient;
import java.net.URI;
import java.nio.file.Path;
import java.util.Optional;
import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.nbt.StringTag;
import net.minecraft.nbt.Tag;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;

/**
 * What /sitereport says in chat, and its buttons: [Report] after "Saved screenshot as …" (F2),
 * [Send report] and [Cancel] under a prepared report, [Sign in]. The buttons are custom click
 * events that the chat screen hands to the game instead of the server (ChatScreenMixin), as chat
 * does with its own "show more" and restrictions buttons.
 */
public final class ReportChat {
    static final int GOLD = 0xE4C084, TEXT = 0xE9EFEE, DIM = 0x9AABA9, ROSE = 0xF2A3B4, GREEN = 0x8FE3A0;
    private static final Identifier SCREENSHOT = CubeUtilityClient.id("report_screenshot");
    private static final Identifier SEND = CubeUtilityClient.id("report_send");
    private static final Identifier CANCEL = CubeUtilityClient.id("report_cancel");
    private static final Identifier SIGN_IN = CubeUtilityClient.id("report_sign_in");

    private ReportChat() {
    }

    // ------------------------------------------------------------------ messages

    /** A line from /sitereport: a gold "Report" mark, then the text. */
    static void say(Component text) {
        MutableComponent line = Component.literal("Report").withColor(GOLD).withStyle(ChatFormatting.BOLD)
                .append(Component.literal(" › ").withStyle(style -> style.withBold(false).withColor(DIM)))
                .append(text.copy().withStyle(style -> style.withBold(false)));
        Minecraft.getInstance().gui.hud.getChat().addClientSystemMessage(line);
    }

    static void say(String text) {
        say(Component.literal(text).withColor(TEXT));
    }

    static void problem(String text) {
        say(Component.literal(text).withColor(ROSE));
    }

    static MutableComponent text(String text) {
        return Component.literal(text).withColor(TEXT);
    }

    static MutableComponent dim(String text) {
        return Component.literal(text).withColor(DIM);
    }

    static MutableComponent button(String label, Identifier click, String payload, String hover, int color) {
        return Component.literal("[" + label + "]").withStyle(style -> style
                .withColor(color)
                .withBold(true)
                .withClickEvent(new ClickEvent.Custom(click, Optional.of(StringTag.valueOf(payload))))
                .withHoverEvent(new HoverEvent.ShowText(Component.literal(hover))));
    }

    static MutableComponent sendButton(long id) {
        return button("Send report", SEND, Long.toString(id), "Sends it to reports.cubecraft.net with your account", GOLD);
    }

    static MutableComponent cancelButton(long id) {
        return button("Cancel", CANCEL, Long.toString(id), "Throws this report away", DIM);
    }

    static MutableComponent signInButton() {
        return button("Sign in", SIGN_IN, "", "Opens the report site sign-in", GOLD);
    }

    /** A link that opens a page in the browser (with Minecraft's usual "open this link?" question). */
    static MutableComponent link(String label, URI uri) {
        return Component.literal("[" + label + "]").withStyle(style -> style
                .withColor(GOLD)
                .withClickEvent(new ClickEvent.OpenUrl(uri))
                .withHoverEvent(new HoverEvent.ShowText(Component.literal(uri.toString()))));
    }

    // ------------------------------------------------------------------ the screenshot message

    /** The screenshot message with [Report] after it; any other message as it was. */
    public static Component withReportButton(Component message) {
        if (!(message.getContents() instanceof TranslatableContents translatable) || !"screenshot.success".equals(translatable.getKey())
                || translatable.getArgs().length == 0 || !(translatable.getArgs()[0] instanceof Component file)
                || !(file.getStyle().getClickEvent() instanceof ClickEvent.OpenFile open)) {
            return message;
        }
        String name = Path.of(open.path()).getFileName().toString();
        MutableComponent button = Component.literal("[Report]").withStyle(style -> style
                .withColor(GOLD)
                .withClickEvent(new ClickEvent.Custom(SCREENSHOT, Optional.of(StringTag.valueOf(name))))
                .withHoverEvent(new HoverEvent.ShowText(Component.literal("Report a player with this screenshot: starts /" + ReportCommand.NAME))));
        return message.copy().append(Component.literal(" ")).append(button);
    }

    // ------------------------------------------------------------------ clicks

    /** Handles a click on one of our buttons; false for any other click, which chat handles itself. */
    public static boolean clicked(ClickEvent event, ChatScreen chat) {
        if (!(event instanceof ClickEvent.Custom custom) || !custom.id().getNamespace().equals(CubeUtilityClient.ID)) {
            return false;
        }
        String payload = custom.payload().flatMap(Tag::asString).orElse("");
        Identifier id = custom.id();
        if (id.equals(SCREENSHOT)) {
            ReportCommand.pickScreenshot(Screenshots.byName(payload));
            chat.insertText("/" + ReportCommand.NAME + " ", true);
        } else if (id.equals(SEND)) {
            ReportCommand.send(parseId(payload));
        } else if (id.equals(CANCEL)) {
            ReportCommand.cancel(parseId(payload));
        } else if (id.equals(SIGN_IN)) {
            ReportCommand.openSignIn();
        } else {
            return false;
        }
        return true;
    }

    private static long parseId(String text) {
        try {
            return Long.parseLong(text);
        } catch (NumberFormatException bad) {
            return -1L;
        }
    }
}
