package dev.cubeutilityclient.mixin;

import com.mojang.blaze3d.font.GlyphProvider;
import dev.cubeutilityclient.render.FontSelection;
import it.unimi.dsi.fastutil.ints.Int2ObjectMap;
import it.unimi.dsi.fastutil.ints.IntList;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import net.minecraft.client.gui.font.FontOption;
import net.minecraft.client.gui.font.FontSet;
import net.minecraft.client.gui.font.glyphs.BakedGlyph;
import net.minecraft.util.RandomSource;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Font sets load in milliseconds instead of seconds (see FontSelection). */
@Mixin(FontSet.class)
public abstract class FontSetMixin {
    @Shadow
    @Final
    private Int2ObjectMap<IntList> glyphsByWidth;

    /** The providers the glyphs-by-width table still has to be made from, until it's needed. */
    @Unique
    private List<GlyphProvider> cubeutilityclient$widthsFrom;

    @Inject(method = "selectProviders", at = @At("HEAD"), cancellable = true)
    private void cubeutilityclient$selectQuickly(List<GlyphProvider.Conditional> providers, Set<FontOption> options, CallbackInfoReturnable<List<GlyphProvider>> cir) {
        this.cubeutilityclient$widthsFrom = null;
        List<GlyphProvider> selected = new ArrayList<>();
        for (GlyphProvider.Conditional provider : providers) {
            if (provider.filter().apply(options)) {
                selected.add(provider.provider());
            }
        }
        List<GlyphProvider> used = FontSelection.used(selected);
        if (used != null) {
            this.cubeutilityclient$widthsFrom = selected;
            cir.setReturnValue(used);
        }
    }

    /** Obfuscated text picks random glyphs of the same width: the table is made on first use. */
    @Inject(method = "getRandomGlyph", at = @At("HEAD"))
    private void cubeutilityclient$widthsWhenNeeded(RandomSource random, int width, CallbackInfoReturnable<BakedGlyph> cir) {
        if (this.cubeutilityclient$widthsFrom != null) {
            synchronized (this) {
                List<GlyphProvider> from = this.cubeutilityclient$widthsFrom;
                if (from != null) {
                    FontSelection.fillWidths(from, this.glyphsByWidth);
                    this.cubeutilityclient$widthsFrom = null;
                }
            }
        }
    }
}
