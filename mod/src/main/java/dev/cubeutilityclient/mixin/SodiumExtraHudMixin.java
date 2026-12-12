package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.hud.HudParts;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Sodium Extra's FPS counter (and coordinates) is drawn after the HUD, outside Fabric's HUD
 * registry: around its drawing the HUD editor moves, resizes or skips it like any other part.
 * Only when Sodium Extra is installed, and nothing breaks if it changes: then the counter simply
 * stays where Sodium Extra puts it.
 */
@Pseudo
@Mixin(targets = "me.flashyreese.mods.sodiumextra.client.gui.SodiumExtraHud")
public abstract class SodiumExtraHudMixin {
    @Inject(method = "onHudRender", at = @At("HEAD"), cancellable = true, require = 0)
    private void cubeutilityclient$moveFpsCounter(GuiGraphicsExtractor graphics, DeltaTracker deltaTracker, CallbackInfo ci) {
        if (!HudParts.enter(HudParts.SODIUM_EXTRA, graphics)) {
            ci.cancel();
        }
    }

    @Inject(method = "onHudRender", at = @At("RETURN"), require = 0)
    private void cubeutilityclient$fpsCounterDrawn(GuiGraphicsExtractor graphics, DeltaTracker deltaTracker, CallbackInfo ci) {
        HudParts.exit(HudParts.SODIUM_EXTRA, graphics);
    }
}
