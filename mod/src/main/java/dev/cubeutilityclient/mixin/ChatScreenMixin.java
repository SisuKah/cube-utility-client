package dev.cubeutilityclient.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import dev.cubeutilityclient.hud.HudParts;
import dev.cubeutilityclient.report.ReportChat;
import net.minecraft.client.gui.ActiveTextCollector;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Style;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The chat screen, two ways:
 *
 * <p>A chat moved in the HUD editor stays where the player put it while they type: the chat
 * screen draws it there, and the mouse is matched to its lines there, so hovering and clicking
 * links work.
 *
 * <p>/sitereport's chat buttons ([Report] after a screenshot, [Send report], [Cancel], [Sign in])
 * are custom click events, which chat would send to the server; the game keeps its own instead,
 * as chat does with its "show more" and restrictions buttons.
 */
@Mixin(ChatScreen.class)
public abstract class ChatScreenMixin {
    @WrapOperation(method = "extractRenderState", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/components/ChatComponent;extractRenderState(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/gui/Font;IIILnet/minecraft/client/gui/components/ChatComponent$DisplayMode;Z)V"))
    private void cubeutilityclient$drawMovedChat(ChatComponent chat, GuiGraphicsExtractor graphics, Font font, int ticks, int mouseX, int mouseY,
            ChatComponent.DisplayMode mode, boolean insertions, Operation<Void> original) {
        int[] mouse = HudParts.chatPoint(mouseX, mouseY);
        HudParts.typingChat(graphics, () -> original.call(chat, graphics, font, ticks, mouse[0], mouse[1], mode, insertions));
    }

    @WrapOperation(method = "mouseClicked", at = @At(value = "NEW",
            target = "(Lnet/minecraft/client/gui/Font;II)Lnet/minecraft/client/gui/ActiveTextCollector$ClickableStyleFinder;"), require = 0)
    private ActiveTextCollector.ClickableStyleFinder cubeutilityclient$clickMovedChat(Font font, int x, int y,
            Operation<ActiveTextCollector.ClickableStyleFinder> original) {
        int[] at = HudParts.chatPoint(x, y);
        return original.call(font, at[0], at[1]);
    }

    @Inject(method = "handleComponentClicked", at = @At("HEAD"), cancellable = true)
    private void cubeutilityclient$reportClick(Style clicked, boolean allowInsertions, CallbackInfoReturnable<Boolean> cir) {
        ClickEvent event = clicked.getClickEvent();
        if (!allowInsertions && event != null && ReportChat.clicked(event, (ChatScreen) (Object) this)) {
            cir.setReturnValue(true);
        }
    }
}
