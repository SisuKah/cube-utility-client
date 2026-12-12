package dev.cubeutilityclient.mixin;

import com.mojang.blaze3d.font.GlyphProvider;
import java.util.List;
import net.minecraft.client.gui.font.FontManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * After putting the missing-glyph fallback first in each font, Minecraft walks every code point
 * of the font, asks the providers for it and throws the answer away: a leftover that keeps the
 * loading threads busy for a second or two. Only the fallback is kept.
 */
@Mixin(FontManager.class)
public abstract class FontManagerMixin {
    @Inject(method = "finalizeProviderLoading", at = @At("HEAD"), cancellable = true)
    private void cubeutilityclient$onlyTheFallback(List<GlyphProvider.Conditional> list, GlyphProvider.Conditional fallback, CallbackInfo ci) {
        list.add(0, fallback);
        ci.cancel();
    }
}
