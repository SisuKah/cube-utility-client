package dev.cubeutilityclient.mixin;

import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import dev.cubeutilityclient.hud.HudParts;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.Gui;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.Hud;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * The HUD editor's frame: each GUI frame starts by telling every HUD part where it drew last time,
 * and Toggle Sprint Display's drawing, at the end of the saving indicator, is closed off once the
 * indicator returns (see HudSavingIndicatorMixin for where it opens).
 */
@Mixin(Gui.class)
public abstract class GuiHudMixin {
    @Inject(method = "extractRenderState", at = @At("HEAD"))
    private void cubeutilityclient$hudFrame(DeltaTracker deltaTracker, boolean shouldRenderLevel, boolean resourcesLoaded, CallbackInfo ci) {
        HudParts.frameStart();
    }

    @WrapOperation(method = "extractRenderState", at = @At(value = "INVOKE",
            target = "Lnet/minecraft/client/gui/Hud;extractSavingIndicator(Lnet/minecraft/client/gui/GuiGraphicsExtractor;Lnet/minecraft/client/DeltaTracker;)V"))
    private void cubeutilityclient$closeSprintDisplay(Hud hud, GuiGraphicsExtractor graphics, DeltaTracker deltaTracker, Operation<Void> original) {
        try {
            original.call(hud, graphics, deltaTracker);
        } finally {
            HudParts.exitTail(graphics);
        }
    }
}
