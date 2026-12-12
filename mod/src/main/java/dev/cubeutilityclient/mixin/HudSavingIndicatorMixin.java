package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.hud.HudParts;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.Hud;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Toggle Sprint Display draws its sprint status at the end of Minecraft's saving indicator, not as
 * a HUD layer. Priority 500 puts this before other mods' default-priority code at the same spot,
 * so its drawing is moved (or hidden) like any other part; GuiHudMixin ends the move afterwards.
 * The saving indicator itself has drawn by then and stays where Minecraft puts it.
 */
@Mixin(value = Hud.class, priority = 500)
public abstract class HudSavingIndicatorMixin {
    @Inject(method = "extractSavingIndicator", at = @At("TAIL"))
    private void cubeutilityclient$openSprintDisplay(GuiGraphicsExtractor graphics, DeltaTracker deltaTracker, CallbackInfo ci) {
        HudParts.enterTail(graphics);
    }
}
