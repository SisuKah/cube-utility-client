package dev.cubeutilityclient.mixin;

import dev.cubeutilityclient.lobby.LobbyDecorations;
import net.minecraft.world.entity.Display;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Far floating decorations aren't drawn in CubeCraft's main lobby (see {@link LobbyDecorations}). */
@Mixin(Display.class)
abstract class DisplayMixin {
    @Inject(method = "shouldRenderAtSqrDistance", at = @At("HEAD"), cancellable = true)
    private void cubeutilityclient$skipFarInLobby(double sqrDistance, CallbackInfoReturnable<Boolean> cir) {
        if (LobbyDecorations.hide(sqrDistance)) {
            cir.setReturnValue(false);
        }
    }
}
