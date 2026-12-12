package dev.cubeutilityclient.report;

import com.mojang.blaze3d.platform.InputConstants;
import dev.cubeutilityclient.render.Fonts;
import dev.cubeutilityclient.render.Paint;
import dev.cubeutilityclient.render.QuadBatch;
import dev.cubeutilityclient.render.Rgb;
import java.util.ArrayList;
import java.util.List;
import java.util.function.IntPredicate;
import net.minecraft.client.Minecraft;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.network.chat.FontDescription;

/**
 * A text box drawn in the client's style, like the Mods page's: the caret stays at the end, Ctrl+A
 * selects everything, Ctrl+V pastes, Ctrl+Backspace takes a word. A password box shows dots, and a
 * box with several lines wraps its text and shows the end of it.
 */
final class ReportField {
    private static final int TEXT = 0xE9EFEE, TEXT_3 = 0x7E8F8D, GOLD = 0xE4C084, ROSE = 0xF2A3B4;

    final String placeholder;
    private final int max;
    private final boolean password, lines;
    private final IntPredicate allowed;
    private String value = "";
    private boolean selectAll;
    private long caretFrom = System.nanoTime();
    /** Where the box was drawn last, in screen pixels, for clicks. */
    float x, y, w, h;
    boolean focused;
    /** Drawn with a rose border, after the site or a check didn't like it. */
    boolean wrong;

    ReportField(String placeholder, int max, boolean password, boolean lines, IntPredicate allowed) {
        this.placeholder = placeholder;
        this.max = max;
        this.password = password;
        this.lines = lines;
        this.allowed = allowed;
    }

    static ReportField text(String placeholder, int max) {
        return new ReportField(placeholder, max, false, false, c -> true);
    }

    String value() {
        return this.value;
    }

    void set(String value) {
        this.value = value == null ? "" : value.length() > this.max ? value.substring(0, this.max) : value;
        this.selectAll = false;
        this.wrong = false;
    }

    boolean isEmpty() {
        return this.value.isBlank();
    }

    void focus() {
        this.focused = true;
        this.caretFrom = System.nanoTime();
    }

    boolean contains(double mx, double my) {
        return mx >= this.x && mx < this.x + this.w && my >= this.y && my < this.y + this.h;
    }

    private void type(String next) {
        this.value = next.length() > this.max ? next.substring(0, this.max) : next;
        this.selectAll = false;
        this.wrong = false;
        this.caretFrom = System.nanoTime();
    }

    /** Keys while the box has the keyboard. Enter on a one-line box is left to the screen. */
    boolean keyPressed(KeyEvent event) {
        Minecraft minecraft = Minecraft.getInstance();
        if (event.isSelectAll()) {
            this.selectAll = !this.value.isEmpty();
            return true;
        }
        if (event.isPaste()) {
            String clip = minecraft.keyboardHandler.getClipboard().replace("\r", "");
            clip = this.lines ? clip.replace("\t", " ") : clip.replaceAll("[\\n\\t]+", " ").strip();
            StringBuilder kept = new StringBuilder();
            clip.codePoints().filter(c -> c == '\n' || c >= 32 && c != 127).filter(c -> c == '\n' || this.allowed.test(c)).forEach(kept::appendCodePoint);
            this.type((this.selectAll ? "" : this.value) + kept);
            return true;
        }
        if ((event.isCopy() || event.isCut()) && this.selectAll && !this.password) {
            minecraft.keyboardHandler.setClipboard(this.value);
            if (event.isCut()) {
                this.type("");
            }
            return true;
        }
        if (event.key() == InputConstants.KEY_BACKSPACE || event.key() == InputConstants.KEY_DELETE) {
            if (this.selectAll) {
                this.type("");
            } else if (!this.value.isEmpty() && event.key() == InputConstants.KEY_BACKSPACE) {
                this.type(event.hasControlDown() ? this.value.replaceAll("\\S*\\s*$", "") : this.value.substring(0, this.value.offsetByCodePoints(this.value.length(), -1)));
            }
            return true;
        }
        if (event.isConfirmation() && this.lines) {
            this.type((this.selectAll ? "" : this.value) + "\n");
            return true;
        }
        return false;
    }

    boolean charTyped(CharacterEvent event) {
        if (!event.isAllowedChatCharacter() || !this.allowed.test(event.codepoint())) {
            return true;
        }
        String base = this.selectAll ? "" : this.value;
        if (base.length() < this.max) {
            this.type(base + event.codepointAsString());
        }
        return true;
    }

    /** Draws the box at (x, y), w × h, with its text in {@code font}. */
    void extract(Paint paint, QuadBatch shapes, float x, float y, float w, float h, FontDescription font, boolean hover, float s, float k) {
        this.x = x;
        this.y = y;
        this.w = w;
        this.h = h;
        float radius = this.lines ? Math.max(8f, 12f * s) : h / 2f;
        int border = this.wrong ? Rgb.alpha(ROSE, 0.8f * k)
                : this.focused ? Rgb.alpha(GOLD, 0.65f * k)
                : Rgb.alpha(0xFFFFFF, (hover ? 0.22f : 0.11f) * k);
        Paint.roundedRect(shapes, x, y, w, h, radius, 1f, Rgb.alpha(0xFFFFFF, (this.focused ? 0.07f : 0.045f) * k), border);

        float size = Fonts.size(font);
        float inner = this.lines ? Math.round(Math.max(10f, 14f * s)) : Math.round(h * 0.45f);
        float maxW = w - 2f * inner;
        String shown = this.password ? "•".repeat(this.value.codePointCount(0, this.value.length())) : this.value;
        boolean empty = shown.isEmpty();
        boolean caret = this.focused && ((System.nanoTime() - this.caretFrom) / 530_000_000L) % 2 == 0;

        if (!this.lines) {
            float base = Math.round(y + h / 2f + size * 0.36f), tx = x + inner;
            if (empty) {
                paint.text(fitEnd(this.placeholder, font, maxW, false), font, tx, base, Rgb.alpha(TEXT_3, k), 0f);
            } else {
                String visible = this.focused ? fitEnd(shown, font, maxW, true) : fitEnd(shown, font, maxW, false);
                float tw = Paint.measure(visible, font, 0f);
                if (this.selectAll) {
                    shapes.rect(tx - 2f, Math.round(base - size * 0.85f), tx + tw + 2f, Math.round(base + size * 0.25f), Rgb.alpha(GOLD, 0.3f * k));
                }
                paint.text(visible, font, tx, base, Rgb.alpha(TEXT, k), 0f);
                if (caret) {
                    float cx = Math.round(tx + tw + 1f);
                    shapes.rect(cx, Math.round(base - size * 0.82f), cx + Math.max(1f, Math.round(s)), Math.round(base + size * 0.18f), Rgb.alpha(GOLD, k));
                }
            }
            if (empty && caret) {
                float cx = Math.round(tx);
                shapes.rect(cx, Math.round(base - size * 0.82f), cx + Math.max(1f, Math.round(s)), Math.round(base + size * 0.18f), Rgb.alpha(GOLD, k));
            }
            return;
        }

        // Several lines: wrap, and show the last ones that fit (that's where the caret is).
        float lineH = Math.round(size * 1.45f);
        int room = Math.max(1, (int) ((h - 2f * inner + (lineH - size)) / lineH));
        List<String> wrapped = empty ? List.of(this.placeholder) : wrap(shown, font, maxW);
        int first = empty ? 0 : Math.max(0, wrapped.size() - room);
        float top = y + inner + size * 0.8f;
        for (int i = first; i < wrapped.size() && i - first < room; i++) {
            paint.text(wrapped.get(i), font, x + inner, Math.round(top + (i - first) * lineH), Rgb.alpha(empty ? TEXT_3 : TEXT, k), 0f);
        }
        if (this.selectAll && !empty) {
            shapes.rect(x + inner - 2f, y + inner - 2f, x + w - inner + 2f, Math.min(y + h - inner, top + (Math.min(room, wrapped.size()) - 1) * lineH + size * 0.3f), Rgb.alpha(GOLD, 0.18f * k));
        }
        if (caret) {
            String last = empty ? "" : wrapped.get(wrapped.size() - 1);
            int row = empty ? 0 : Math.min(room, wrapped.size()) - 1;
            float cx = Math.round(x + inner + Paint.measure(last, font, 0f) + 1f);
            float base = Math.round(top + row * lineH);
            shapes.rect(cx, Math.round(base - size * 0.82f), cx + Math.max(1f, Math.round(s)), Math.round(base + size * 0.18f), Rgb.alpha(GOLD, k));
        }
    }

    /** The text cut to fit: its end while typing (where the caret is), else its start with "…". */
    private static String fitEnd(String text, FontDescription font, float maxW, boolean keepEnd) {
        if (maxW <= 0f || Paint.measure(text, font, 0f) <= maxW) {
            return text;
        }
        if (keepEnd) {
            String cut = text;
            while (cut.length() > 1 && Paint.measure("…" + cut, font, 0f) > maxW) {
                cut = cut.substring(1);
            }
            return "…" + cut;
        }
        String cut = text;
        while (!cut.isEmpty() && Paint.measure(cut + "…", font, 0f) > maxW) {
            cut = cut.substring(0, cut.length() - 1);
        }
        return cut.stripTrailing() + "…";
    }

    /** Lines that fit {@code maxW}, breaking at spaces (or anywhere in a very long word) and at new lines. */
    static List<String> wrap(String text, FontDescription font, float maxW) {
        List<String> out = new ArrayList<>();
        for (String paragraph : text.split("\n", -1)) {
            StringBuilder line = new StringBuilder();
            for (String word : paragraph.split(" ", -1)) {
                String attempt = line.isEmpty() ? word : line + " " + word;
                if (Paint.measure(attempt, font, 0f) <= maxW) {
                    line.setLength(0);
                    line.append(attempt);
                    continue;
                }
                if (!line.isEmpty()) {
                    out.add(line.toString());
                    line.setLength(0);
                }
                String rest = word;
                while (Paint.measure(rest, font, 0f) > maxW && rest.length() > 1) {
                    int cut = rest.length() - 1;
                    while (cut > 1 && Paint.measure(rest.substring(0, cut), font, 0f) > maxW) {
                        cut--;
                    }
                    out.add(rest.substring(0, cut));
                    rest = rest.substring(cut);
                }
                line.append(rest);
            }
            out.add(line.toString());
        }
        return out;
    }
}
