package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.hud.HudParts;
import net.minecraft.client.gui.navigation.ScreenRectangle;
import net.minecraft.client.renderer.state.gui.GuiRenderState;
import net.minecraft.client.renderer.state.gui.ScreenArea;
import org.jspecify.annotations.Nullable;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * The HUD editor's measuring tape: every rectangle, text, item and picture drawn on the GUI passes
 * here once with its bounds on screen, and while a HUD part draws, the part hears where it landed.
 */
@Mixin(GuiRenderState.class)
public abstract class GuiRenderStateMixin {
    @Shadow
    private @Nullable ScreenRectangle lastElementBounds;

    @Inject(method = "findAppropriateNode", at = @At("RETURN"))
    private void cubeutilityclient$measureHudPart(ScreenArea area, CallbackInfoReturnable<Boolean> cir) {
        if (HudParts.measuring && cir.getReturnValueZ()) {
            HudParts.measure(this.lastElementBounds);
        }
    }
}
