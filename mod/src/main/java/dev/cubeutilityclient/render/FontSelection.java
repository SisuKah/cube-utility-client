package dev.cubeutilityclient.render;

import com.mojang.blaze3d.font.GlyphProvider;
import com.mojang.blaze3d.font.SpaceProvider;
import com.mojang.blaze3d.font.TrueTypeGlyphProvider;
import com.mojang.blaze3d.font.UnbakedGlyph;
import it.unimi.dsi.fastutil.ints.Int2ObjectMap;
import it.unimi.dsi.fastutil.ints.IntArrayList;
import it.unimi.dsi.fastutil.ints.IntIterator;
import it.unimi.dsi.fastutil.ints.IntList;
import it.unimi.dsi.fastutil.ints.IntSet;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;
import net.minecraft.client.gui.font.glyphs.SpecialGlyphs;
import net.minecraft.client.gui.font.providers.BitmapProvider;
import net.minecraft.client.gui.font.providers.UnihexProvider;
import net.minecraft.util.Mth;

/**
 * Minecraft's font set loading (FontSet.selectProviders), with the same result in a fraction of
 * the time. Minecraft walks every code point any provider of a font has (well over 100,000 with
 * the Unicode font), asking each provider in turn whether it has that one. Every menu font of
 * this mod falls back to the default font, and CubeCraft's resource pack puts 55 more providers
 * in front of the default font's, so that walk cost about 8 seconds of every start, the window
 * not responding meanwhile.
 *
 * <p>For Minecraft's own provider types the code points a provider has are exactly the ones it
 * lists, so a provider is in use when it lists one that no earlier provider listed: a few bit
 * operations per provider. Providers of other types are still asked code point by code point,
 * where Minecraft would ask them. The table of glyphs by width (only for obfuscated text) is made
 * the first time obfuscated text needs it.
 */
public final class FontSelection {
    private static final int MAX_CODEPOINT = 0x10FFFF;
    private static final int WORDS = (MAX_CODEPOINT >>> 6) + 1;

    /** Each provider's code points, made once: fonts share providers through references. */
    private static final Map<GlyphProvider, Bits> KNOWN = Collections.synchronizedMap(new WeakHashMap<>());
    private static final Bits UNUSABLE = new Bits(0, new long[0]);

    private FontSelection() {
    }

    /** Code points as bits, from word {@code firstWord} on. */
    private record Bits(int firstWord, long[] words) {
    }

    /**
     * The providers Minecraft would keep, in order, or null to leave the choice to Minecraft
     * (a provider listed a code point outside Unicode).
     */
    public static List<GlyphProvider> used(List<GlyphProvider> selected) {
        long[] taken = new long[WORDS];
        long[] all = null;
        Set<GlyphProvider> used = new HashSet<>();
        for (GlyphProvider provider : selected) {
            if (listsExactly(provider)) {
                Bits bits = bits(provider);
                if (bits == null) {
                    return null;
                }
                if (take(taken, bits)) {
                    used.add(provider);
                }
            } else {
                if (all == null && (all = union(selected)) == null) {
                    return null;
                }
                if (ask(provider, all, taken, null)) {
                    used.add(provider);
                }
            }
        }
        return selected.stream().filter(used::contains).toList();
    }

    /** Fills the glyphs-by-width table exactly as Minecraft's walk does. */
    public static void fillWidths(List<GlyphProvider> selected, Int2ObjectMap<IntList> byWidth) {
        long[] taken = new long[WORDS];
        long[] all = null;
        for (GlyphProvider provider : selected) {
            if (listsExactly(provider)) {
                Bits bits = bits(provider);
                if (bits == null) {
                    return;
                }
                long[] words = bits.words();
                for (int i = 0; i < words.length; i++) {
                    int at = bits.firstWord() + i;
                    long open = words[i] & ~taken[at];
                    while (open != 0L) {
                        int bit = Long.numberOfTrailingZeros(open);
                        open &= open - 1;
                        UnbakedGlyph glyph = provider.getGlyph((at << 6) | bit);
                        if (glyph != null) {
                            taken[at] |= 1L << bit;
                            addWidth(byWidth, (at << 6) | bit, glyph);
                        }
                    }
                }
            } else {
                if (all == null && (all = union(selected)) == null) {
                    return;
                }
                ask(provider, all, taken, byWidth);
            }
        }
    }

    /**
     * Minecraft's own provider types: getGlyph gives a glyph exactly for the code points
     * getSupportedGlyphs lists (other types, such as the all-missing fallback, may not).
     */
    private static boolean listsExactly(GlyphProvider provider) {
        Class<?> type = provider.getClass();
        return type == BitmapProvider.class || type == UnihexProvider.class || type == SpaceProvider.class || type == TrueTypeGlyphProvider.class;
    }

    /** Marks a provider's code points taken; true if any was still free. */
    private static boolean take(long[] taken, Bits bits) {
        boolean fresh = false;
        long[] words = bits.words();
        for (int i = 0; i < words.length; i++) {
            int at = bits.firstWord() + i;
            if ((words[i] & ~taken[at]) != 0L) {
                fresh = true;
            }
            taken[at] |= words[i];
        }
        return fresh;
    }

    /**
     * Asks a provider for every code point of the font no earlier provider had, the way
     * Minecraft asks it; true if it had any.
     */
    private static boolean ask(GlyphProvider provider, long[] all, long[] taken, Int2ObjectMap<IntList> byWidth) {
        boolean had = false;
        for (int at = 0; at < WORDS; at++) {
            long open = all[at] & ~taken[at];
            while (open != 0L) {
                int bit = Long.numberOfTrailingZeros(open);
                open &= open - 1;
                UnbakedGlyph glyph = provider.getGlyph((at << 6) | bit);
                if (glyph != null) {
                    taken[at] |= 1L << bit;
                    had = true;
                    if (byWidth != null) {
                        addWidth(byWidth, (at << 6) | bit, glyph);
                    }
                }
            }
        }
        return had;
    }

    private static void addWidth(Int2ObjectMap<IntList> byWidth, int codepoint, UnbakedGlyph glyph) {
        if (glyph.info() != SpecialGlyphs.MISSING) {
            byWidth.computeIfAbsent(Mth.ceil(glyph.info().getAdvance(false)), width -> new IntArrayList()).add(codepoint);
        }
    }

    /** Every code point any provider of the font lists, or null if one is outside Unicode. */
    private static long[] union(List<GlyphProvider> selected) {
        long[] all = new long[WORDS];
        for (GlyphProvider provider : selected) {
            Bits bits = listsExactly(provider) ? bits(provider) : read(provider.getSupportedGlyphs());
            if (bits == null) {
                return null;
            }
            long[] words = bits.words();
            for (int i = 0; i < words.length; i++) {
                all[bits.firstWord() + i] |= words[i];
            }
        }
        return all;
    }

    /** A provider of Minecraft's own types never changes, so its code points are read once. */
    private static Bits bits(GlyphProvider provider) {
        Bits bits = KNOWN.get(provider);
        if (bits == null) {
            bits = read(provider.getSupportedGlyphs());
            KNOWN.put(provider, bits == null ? UNUSABLE : bits);
        }
        return bits == UNUSABLE ? null : bits;
    }

    private static Bits read(IntSet codepoints) {
        int min = Integer.MAX_VALUE;
        int max = -1;
        for (IntIterator it = codepoints.iterator(); it.hasNext(); ) {
            int codepoint = it.nextInt();
            if (codepoint < 0 || codepoint > MAX_CODEPOINT) {
                return null;
            }
            min = Math.min(min, codepoint);
            max = Math.max(max, codepoint);
        }
        if (max < 0) {
            return new Bits(0, new long[0]);
        }
        int first = min >>> 6;
        long[] words = new long[(max >>> 6) - first + 1];
        for (IntIterator it = codepoints.iterator(); it.hasNext(); ) {
            int codepoint = it.nextInt();
            words[(codepoint >>> 6) - first] |= 1L << codepoint;
        }
        return new Bits(first, words);
    }
}
