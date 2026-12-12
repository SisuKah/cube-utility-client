package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.report.ReportChat;
import java.util.function.Consumer;
import net.minecraft.client.Screenshot;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyArg;

/** Screenshots taken with F2 get a [Report] button after "Saved screenshot as …" in chat. */
@Mixin(Screenshot.class)
public abstract class ScreenshotMixin {
    @ModifyArg(method = "grab(Lnet/minecraft/client/Minecraft;Z)V",
            at = @At(value = "INVOKE", target = "Lnet/minecraft/client/Screenshot;grab(Ljava/io/File;Lcom/mojang/blaze3d/pipeline/RenderTarget;Ljava/util/function/Consumer;)V"),
            index = 2)
    private static Consumer<Component> cubeutilityclient$reportButton(Consumer<Component> callback) {
        return message -> callback.accept(ReportChat.withReportButton(message));
    }
}
