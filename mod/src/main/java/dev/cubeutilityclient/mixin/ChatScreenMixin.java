package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.report.ReportChat;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.network.chat.ClickEvent;
import net.minecraft.network.chat.Style;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * /sitereport's chat buttons ([Report] after a screenshot, [Send report], [Cancel], [Sign in]) are
 * custom click events, which chat would send to the server; the game keeps its own instead, as
 * chat does with its "show more" and restrictions buttons.
 */
@Mixin(ChatScreen.class)
public abstract class ChatScreenMixin {
    @Inject(method = "handleComponentClicked", at = @At("HEAD"), cancellable = true)
    private void cubeutilityclient$reportClick(Style clicked, boolean allowInsertions, CallbackInfoReturnable<Boolean> cir) {
        ClickEvent event = clicked.getClickEvent();
        if (!allowInsertions && event != null && ReportChat.clicked(event, (ChatScreen) (Object) this)) {
            cir.setReturnValue(true);
        }
    }
}
