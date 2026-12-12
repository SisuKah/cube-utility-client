package dev.cubeutilityclient.settings;

import dev.cubeutilityclient.CubeUtilityClient;
import dev.cubeutilityclient.render.Fonts;
import dev.cubeutilityclient.render.Paint;
import dev.cubeutilityclient.render.QuadBatch;
import dev.cubeutilityclient.render.Rgb;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.Supplier;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.network.chat.FontDescription;
import net.minecraft.sounds.SoundEvents;

/**
 * Your stats: the player's own CubeCraft stats, as Cube Utility last read them from their Profile
 * menus (it reads them by itself in a lobby, about every 6 hours, for every account). The tab is
 * private: only the player sees it. The leaderboard website shows the stats to others only if the
 * player answered Yes to "Do you want to join the leaderboard website?"; the row at the top says
 * whether they're on it, and joins or leaves.
 *
 * <p>A chip for the profile and each game, and one for all the old games together; picking one
 * shows its stats. Everything comes from Cube Utility by reflection, the way its settings do
 * ({@code PublicStats.yourStats()}, {@code leaderboardAction()}, {@code readingNow()}); without a
 * Cube Utility that has them, {@link #available()} is false and the tab isn't listed.
 */
final class StatsPanel {
    private static final int TEXT = 0xE9EFEE, TEXT_2 = 0x9AABA9, TEXT_3 = 0x7E8F8D, GOLD = 0xE4C084, GOLD_DIM = 0xCDA76A;
    private static final String OLD_GAMES = "Old games";
    /** How often the stats are asked for again while the tab shows. */
    private static final long REFRESH_NS = 1_000_000_000L;
    /** The chip last looked at, so coming back to the tab shows it again. */
    private static String remembered = "";

    /** One stat: its name and its value as CubeCraft writes it. */
    record Stat(String label, String value) {
    }

    /** The profile or one game: its name, a note such as "read 2 h ago", and its stats. */
    record Section(String name, String note, boolean old, List<Stat> stats) {
    }

    /** Whose stats, and each section, in Cube Utility's order (profile, games, old games). */
    record View(String name, List<Section> sections) {
    }

    private record Chip(String title, float x, float y, float w, float h) {
    }

    /** One line of the list: a heading (an old game's name and note) or a stat. */
    private record Line(String label, String value, boolean heading, float top, float height) {
    }

    private View view;
    /** Cube Utility's leaderboard row (a FeatureAction), or null. */
    private Object action;
    private boolean reading;
    private long readAt;
    private String chosen = remembered;
    private final List<Chip> chips = new ArrayList<>();
    private final List<Line> lines = new ArrayList<>();
    private boolean stale = true;
    private float x, y, w, h, s, g;
    private float scroll, scrollGoal, contentHeight, chipsTop, listTop;
    private long lastFrame = System.nanoTime();
    private FontDescription nameFont, descFont, headFont, labelFont, valueFont, chipFont, buttonFont, bigFont;
    private float padX, padY, gap, gutter, controlH, lineGap, chipH, chipPad, buttonPad, spacing, rowH, headH, actionH;

    StatsPanel() {
        this.refresh();
    }

    // ------------------------------------------------------------------ Cube Utility

    /** Cube Utility's side of the tab, found once. */
    private static final class Api {
        final Method yourStats, leaderboardAction, readingNow;
        final Method title, sections, sectionName, sectionNote, sectionStats, statLabel, statValues;
        final Method actionLabel, actionDescription, actionButton, actionClick;

        Api() throws ReflectiveOperationException {
            Class<?> feature = Class.forName("dev.cubeutility.features.PublicStats");
            this.yourStats = feature.getMethod("yourStats");
            this.leaderboardAction = feature.getMethod("leaderboardAction");
            this.readingNow = feature.getMethod("readingNow");
            Class<?> view = Class.forName("dev.cubeutility.common.cubestats.StatsView");
            this.title = view.getMethod("title");
            this.sections = view.getMethod("sections");
            Class<?> section = Class.forName("dev.cubeutility.common.cubestats.StatsView$Section");
            this.sectionName = section.getMethod("name");
            this.sectionNote = section.getMethod("note");
            this.sectionStats = section.getMethod("rows");
            Class<?> row = Class.forName("dev.cubeutility.common.cubestats.StatsView$Row");
            this.statLabel = row.getMethod("label");
            this.statValues = row.getMethod("values");
            Class<?> featureAction = Class.forName("dev.cubeutility.feature.FeatureAction");
            this.actionLabel = featureAction.getMethod("label");
            this.actionDescription = featureAction.getMethod("description");
            this.actionButton = featureAction.getMethod("button");
            this.actionClick = featureAction.getMethod("onClick");
        }
    }

    private static Api api;
    private static boolean looked;

    private static Api api() {
        if (!looked) {
            looked = true;
            if (FabricLoader.getInstance().isModLoaded("cubeutility")) {
                try {
                    api = new Api();
                } catch (ReflectiveOperationException | LinkageError error) {
                    CubeUtilityClient.LOGGER.info("This Cube Utility doesn't give the client your stats yet ({})", error.toString());
                }
            }
        }
        return api;
    }

    /** Whether the tab can show: Cube Utility is installed and gives the client your stats. */
    static boolean available() {
        return api() != null;
    }

    /** Asks Cube Utility for the stats again; the list is laid out again only when they changed. */
    private void refresh() {
        this.readAt = System.nanoTime();
        Api api = api();
        if (api == null) {
            return;
        }
        View fresh;
        try {
            this.reading = (Boolean) api.readingNow.invoke(null);
            this.action = api.leaderboardAction.invoke(null);
            Object stats = api.yourStats.invoke(null);
            fresh = stats == null ? null : read(api, stats);
        } catch (ReflectiveOperationException | RuntimeException error) {
            CubeUtilityClient.LOGGER.warn("Your stats couldn't be read from Cube Utility", error);
            fresh = null;
        }
        if (fresh == null ? this.view != null : !fresh.equals(this.view)) {
            this.view = fresh;
            this.stale = true;
        }
    }

    private static View read(Api api, Object stats) throws ReflectiveOperationException {
        List<Section> sections = new ArrayList<>();
        for (Object section : (List<?>) api.sections.invoke(stats)) {
            String note = String.valueOf(api.sectionNote.invoke(section));
            boolean old = note.startsWith("old game");
            if (old) {
                note = note.replaceFirst("^old game\\s*·?\\s*", "");
            }
            List<Stat> list = new ArrayList<>();
            for (Object row : (List<?>) api.sectionStats.invoke(section)) {
                List<?> values = (List<?>) api.statValues.invoke(row);
                list.add(new Stat(String.valueOf(api.statLabel.invoke(row)), values.isEmpty() ? "" : String.valueOf(values.get(0))));
            }
            sections.add(new Section(String.valueOf(api.sectionName.invoke(section)), note, old, List.copyOf(list)));
        }
        return new View(String.valueOf(api.title.invoke(stats)), List.copyOf(sections));
    }

    /** One of the leaderboard row's texts, or "" when there's no row. */
    private String actionText(Method part) {
        Api api = api();
        if (api == null || this.action == null) {
            return "";
        }
        try {
            Object text = ((Supplier<?>) part.invoke(this.action)).get();
            return text == null ? "" : text.toString();
        } catch (ReflectiveOperationException | RuntimeException error) {
            return "";
        }
    }

    /** The header's small print: whose stats and when they were read, or how they get here. */
    String credit() {
        if (this.view == null) {
            return "Read from your CubeCraft Profile, in a lobby, about every 6 hours.";
        }
        String note = this.view.sections().isEmpty() ? "" : this.view.sections().get(0).note();
        return this.view.name() + (note.isEmpty() ? "" : " · " + note) + " · updates by itself in a lobby, about every 6 hours";
    }

    // ------------------------------------------------------------------ layout

    /** The panel's area in screen pixels, and the page's scale. */
    void place(float x, float y, float w, float h, float s, float g) {
        this.x = x;
        this.y = y;
        this.w = w;
        this.h = h;
        this.s = s;
        this.g = g;
        this.nameFont = Fonts.label(Math.max(11f, 14f * s));
        this.descFont = Fonts.label(Math.max(9f, 11.5f * s));
        this.headFont = Fonts.strong(Math.max(8f, 10f * s));
        this.labelFont = Fonts.label(Math.max(10f, 12.5f * s));
        this.valueFont = Fonts.strong(Math.max(10f, 12.5f * s));
        this.chipFont = Fonts.label(Math.max(10f, 12f * s));
        this.buttonFont = Fonts.strong(Math.max(8f, 10f * s));
        this.bigFont = Fonts.label(Math.max(12f, 16f * s));
        this.spacing = Math.max(1.2f, 1.8f * s);
        this.padX = Math.round(Math.max(8f, 14f * s));
        this.padY = Math.round(Math.max(7f, 11f * s));
        this.gap = Math.round(Math.max(10f, 20f * s));
        this.gutter = Math.round(Math.max(8f, 12f * s));
        this.controlH = Math.round(Math.max(20f, 30f * s));
        this.lineGap = Math.round(Math.max(2f, 4f * s));
        this.chipH = Math.round(Math.max(22f, 30f * s));
        this.chipPad = Math.round(Math.max(10f, 14f * s));
        this.buttonPad = Math.round(Math.max(12f, 18f * s));
        this.rowH = Math.round(Math.max(22f, 32f * s));
        this.headH = Math.round(Math.max(26f, 40f * s));
        // The leaderboard row: its name and two lines of what it means.
        this.actionH = Math.round(2f * this.padY + Math.max(this.controlH, Fonts.size(this.nameFont) + this.lineGap + 2f + 2f * Fonts.size(this.descFont) + this.lineGap));
        this.stale = true;
    }

    private void relayout() {
        this.stale = false;
        this.chips.clear();
        this.lines.clear();
        this.chipsTop = Math.round(this.y + this.actionH + Math.max(10f, 16f * this.s));
        this.listTop = this.chipsTop;
        this.contentHeight = 0f;
        if (this.view == null) {
            return;
        }
        // A chip for the profile and each game, then one for every old game together.
        List<String> titles = new ArrayList<>();
        boolean anyOld = false;
        for (Section section : this.view.sections()) {
            if (section.old()) {
                anyOld = true;
            } else {
                titles.add(section.name());
            }
        }
        if (anyOld) {
            titles.add(OLD_GAMES);
        }
        if (titles.isEmpty()) {
            return;
        }
        if (!titles.contains(this.chosen)) {
            this.chosen = titles.get(0);
        }
        float cx = this.x, cy = this.chipsTop, between = Math.round(Math.max(6f, 8f * this.s)), right = this.x + this.w - this.gutter;
        for (String title : titles) {
            float cw = Math.round(Paint.measure(title, this.chipFont, 0f) + 2f * this.chipPad);
            if (cx > this.x && cx + cw > right) {
                cx = this.x;
                cy += this.chipH + between;
            }
            this.chips.add(new Chip(title, cx, cy, cw, this.chipH));
            cx += cw + between;
        }
        this.listTop = Math.round(cy + this.chipH + Math.max(10f, 16f * this.s));

        float top = 0f;
        for (Section section : this.view.sections()) {
            boolean shown = OLD_GAMES.equals(this.chosen) ? section.old() : !section.old() && section.name().equals(this.chosen);
            if (!shown) {
                continue;
            }
            // Each section starts with when it was read; old games also with their name.
            String heading = section.old() ? section.name() : section.note();
            String note = section.old() ? section.note() : "";
            this.lines.add(new Line(heading, note, true, top, this.headH));
            top += this.headH;
            for (Stat stat : section.stats()) {
                this.lines.add(new Line(stat.label(), stat.value(), false, top, this.rowH));
                top += this.rowH;
            }
            if (section.stats().isEmpty()) {
                this.lines.add(new Line("Nothing read for it yet.", "", false, top, this.rowH));
                top += this.rowH;
            }
        }
        this.contentHeight = top + this.padY;
    }

    boolean contains(double mx, double my) {
        return mx >= this.x && mx < this.x + this.w && my >= this.y && my < this.y + this.h;
    }

    // ------------------------------------------------------------------ drawing

    void extract(GuiGraphicsExtractor graphics, Paint paint, float mx, float my, float k) {
        long now = System.nanoTime();
        if (now - this.readAt > REFRESH_NS) {
            this.refresh();
        }
        if (this.stale) {
            this.relayout();
        }
        float dt = Math.min(0.1f, (now - this.lastFrame) / 1e9f);
        this.lastFrame = now;
        float view = this.y + this.h - this.listTop;
        float maxScroll = Math.max(0f, this.contentHeight - view);
        this.scrollGoal = Math.max(0f, Math.min(maxScroll, this.scrollGoal));
        this.scroll += (this.scrollGoal - this.scroll) * Math.min(1f, dt * 14f);
        this.scroll = Math.max(0f, Math.min(maxScroll, this.scroll));

        this.extractAction(paint, mx, my, k);
        if (this.view == null) {
            this.extractEmpty(paint, k);
            return;
        }
        this.extractChips(paint, mx, my, k);
        graphics.enableScissor((int) Math.floor(this.x / this.g), (int) Math.floor(this.listTop / this.g), (int) Math.ceil((this.x + this.w) / this.g),
                (int) Math.ceil((this.y + this.h) / this.g));
        try {
            // Every shape goes in one batch made before any text, so text always sits on top.
            QuadBatch shapes = paint.solid();
            float left = this.x, right = this.x + this.w - this.gutter;
            boolean overList = mx >= left && mx < right && my >= this.listTop && my < this.y + this.h;
            Line previous = null;
            for (Line line : this.lines) {
                float top = this.listTop - this.scroll + line.top;
                if (top + line.height >= this.listTop && top <= this.y + this.h) {
                    if (line.heading) {
                        this.extractHeading(paint, shapes, line, top, k);
                    } else {
                        if (previous != null && !previous.heading) {
                            shapes.rect(left + this.padX, top, right - this.padX, top + 1f, Rgb.alpha(0xFFFFFF, 0.05f * k));
                        }
                        if (overList && my >= top && my < top + line.height) {
                            Paint.roundedRect(shapes, left, top + 1f, right - left, line.height - 2f, Math.max(6f, 10f * this.s), 0f, Rgb.alpha(0xFFFFFF, 0.03f * k), 0);
                        }
                        float base = Math.round(top + line.height / 2f + Fonts.size(this.labelFont) * 0.36f);
                        float valueW = Paint.measure(line.value, this.valueFont, 0f);
                        float labelW = right - left - 2f * this.padX - valueW - this.gap;
                        paint.text(SettingsScreen.fit(line.label, this.labelFont, labelW), this.labelFont, left + this.padX, base, Rgb.alpha(TEXT_2, k), 0f);
                        paint.text(line.value, this.valueFont, Math.round(right - this.padX - valueW), base, Rgb.alpha(TEXT, k), 0f);
                    }
                }
                previous = line;
            }
        } finally {
            graphics.disableScissor();
        }
        if (maxScroll > 0f) {
            float thumb = Math.max(24f, view * view / this.contentHeight);
            float ty = this.listTop + (view - thumb) * (this.scroll / maxScroll);
            Paint.roundedRect(paint.solid(), this.x + this.w - 4f, ty, 3f, thumb, 1.5f, 0f, Rgb.alpha(GOLD, 0.35f * k), 0);
        }
    }

    /** The leaderboard row: on it or not, what that means, and Join or Leave. */
    private void extractAction(Paint paint, float mx, float my, float k) {
        Api api = api();
        if (api == null) {
            return;
        }
        String label = this.actionText(api.actionLabel), description = this.actionText(api.actionDescription), button = this.actionText(api.actionButton);
        float left = this.x, right = this.x + this.w - this.gutter, top = this.y;
        QuadBatch shapes = paint.solid();
        Paint.roundedRect(shapes, left, top, right - left, this.actionH, Math.max(8f, 12f * this.s), 1f, Rgb.alpha(0xFFFFFF, 0.035f * k), Rgb.alpha(0xFFFFFF, 0.08f * k));
        float bw = button.isEmpty() ? 0f : this.buttonWidth(button);
        float tx = left + this.padX, textW = right - left - 2f * this.padX - bw - (bw > 0f ? this.gap : 0f);
        float nameSize = Fonts.size(this.nameFont), descSize = Fonts.size(this.descFont);
        List<String> wrapped = ShelfPanel.wrap(description, this.descFont, textW, 2);
        float block = nameSize + this.lineGap + 2f + wrapped.size() * descSize + Math.max(0, wrapped.size() - 1) * this.lineGap;
        float textTop = top + (this.actionH - block) / 2f;
        if (bw > 0f) {
            float bx = Math.round(right - this.padX - bw), cy = top + this.actionH / 2f;
            boolean over = this.overButton(mx, my, button);
            float btop = Math.round(cy - this.controlH / 2f);
            int border = over ? Rgb.alpha(GOLD, 0.75f * k) : Rgb.alpha(0xFFFFFF, 0.16f * k);
            Paint.roundedRect(shapes, bx, btop, bw, this.controlH, this.controlH / 2f, 1f, Rgb.alpha(0xFFFFFF, (over ? 0.09f : 0.04f) * k), border);
            int color = over ? Rgb.alpha(0xF6E3BC, k) : Rgb.alpha(TEXT, k);
            paint.text(button.toUpperCase(Locale.ROOT), this.buttonFont, Math.round(bx + this.buttonPad), Math.round(cy + Fonts.size(this.buttonFont) * 0.36f), color, this.spacing);
        }
        paint.text(SettingsScreen.fit(label, this.nameFont, textW), this.nameFont, tx, Math.round(textTop + nameSize * 0.8f), Rgb.alpha(TEXT, k), 0f);
        float baseline = textTop + nameSize + this.lineGap + 2f + descSize * 0.8f;
        for (String line : wrapped) {
            paint.text(line, this.descFont, tx, Math.round(baseline), Rgb.alpha(TEXT_3, k), 0f);
            baseline += descSize + this.lineGap;
        }
    }

    private float buttonWidth(String label) {
        return Math.round(Paint.measure(label.toUpperCase(Locale.ROOT), this.buttonFont, this.spacing) + 2f * this.buttonPad);
    }

    private boolean overButton(double mx, double my, String button) {
        if (button.isEmpty()) {
            return false;
        }
        float bw = this.buttonWidth(button), right = this.x + this.w - this.gutter;
        float bx = Math.round(right - this.padX - bw), cy = this.y + this.actionH / 2f;
        return mx >= bx && mx < bx + bw && my >= cy - this.controlH / 2f && my < cy + this.controlH / 2f;
    }

    private void extractChips(Paint paint, float mx, float my, float k) {
        QuadBatch shapes = paint.solid();
        for (Chip chip : this.chips) {
            boolean chosen = chip.title.equals(this.chosen);
            boolean over = !chosen && mx >= chip.x && mx < chip.x + chip.w && my >= chip.y && my < chip.y + chip.h;
            int fill = chosen ? Rgb.alpha(GOLD, 0.15f * k) : Rgb.alpha(0xFFFFFF, (over ? 0.07f : 0.035f) * k);
            int border = chosen ? Rgb.alpha(GOLD, 0.6f * k) : Rgb.alpha(0xFFFFFF, (over ? 0.2f : 0.09f) * k);
            Paint.roundedRect(shapes, chip.x, chip.y, chip.w, chip.h, chip.h / 2f, 1f, fill, border);
            int color = chosen ? Rgb.alpha(GOLD, k) : Rgb.alpha(over ? TEXT : TEXT_2, k);
            paint.text(chip.title, this.chipFont, Math.round(chip.x + this.chipPad), Math.round(chip.y + chip.h / 2f + Fonts.size(this.chipFont) * 0.36f), color, 0f);
        }
    }

    private void extractHeading(Paint paint, QuadBatch shapes, Line line, float top, float k) {
        float right = this.x + this.w - this.gutter - this.padX;
        float tx = this.x + this.padX, base = Math.round(top + line.height - Math.max(9f, 13f * this.s));
        String text = SettingsScreen.fit(line.label.toUpperCase(Locale.ROOT), this.headFont, right - tx);
        paint.text(text, this.headFont, tx, base, Rgb.alpha(GOLD_DIM, 0.9f * k), this.spacing);
        float after = Math.round(tx + Paint.measure(text, this.headFont, this.spacing) + Math.max(8f, 12f * this.s));
        if (!line.value.isEmpty()) {
            // An old game's heading: its name, then when it was read.
            paint.text(line.value, this.descFont, after, base, Rgb.alpha(TEXT_3, k), 0f);
            after = Math.round(after + Paint.measure(line.value, this.descFont, 0f) + Math.max(8f, 12f * this.s));
        }
        float lineY = Math.round(base - Fonts.size(this.headFont) * 0.35f);
        if (after < right) {
            shapes.rect(after, lineY, right, lineY + 1f, Rgb.alpha(0xFFFFFF, 0.06f * k));
        }
    }

    /** No stats read yet: how they get here. */
    private void extractEmpty(Paint paint, float k) {
        float top = this.chipsTop + Math.max(24f, 40f * this.s);
        String first = this.reading ? "Reading your Profile now…" : "No stats yet.";
        paint.text(first, this.bigFont, Math.round(this.x + this.padX), Math.round(top + Fonts.size(this.bigFont)), Rgb.alpha(TEXT, k), 0f);
        String more = "Cube Utility reads them from your CubeCraft Profile by itself: join CubeCraft and stand in a lobby for a few seconds."
                + " They're kept on this computer, and only you see them here.";
        float baseline = top + Fonts.size(this.bigFont) + Math.max(10f, 14f * this.s) + Fonts.size(this.descFont);
        for (String line : ShelfPanel.wrap(more, this.descFont, this.w - this.gutter - 2f * this.padX, 4)) {
            paint.text(line, this.descFont, Math.round(this.x + this.padX), Math.round(baseline), Rgb.alpha(TEXT_3, k), 0f);
            baseline += Fonts.size(this.descFont) + this.lineGap;
        }
    }

    // ------------------------------------------------------------------ input

    /** A click at a point in screen pixels, inside the panel. */
    boolean mouseClicked(double mx, double my) {
        Api api = api();
        if (api != null && this.action != null) {
            String button = this.actionText(api.actionButton);
            if (this.overButton(mx, my, button)) {
                try {
                    ((Runnable) api.actionClick.invoke(this.action)).run();
                } catch (ReflectiveOperationException | RuntimeException error) {
                    CubeUtilityClient.LOGGER.warn("The leaderboard button didn't work", error);
                }
                Minecraft.getInstance().getSoundManager().play(SimpleSoundInstance.forUI(SoundEvents.UI_BUTTON_CLICK, 1f));
                this.refresh();
                return true;
            }
        }
        for (Chip chip : this.chips) {
            if (mx >= chip.x && mx < chip.x + chip.w && my >= chip.y && my < chip.y + chip.h) {
                this.choose(chip.title);
                return true;
            }
        }
        return true;
    }

    boolean mouseScrolled(double amount) {
        if (this.contentHeight <= this.y + this.h - this.listTop) {
            return false;
        }
        this.scrollGoal -= (float) amount * this.rowH * 2f;
        return true;
    }

    /** Left and Right: the previous or next chip. */
    void step(int by) {
        for (int i = 0; i < this.chips.size(); i++) {
            if (this.chips.get(i).title.equals(this.chosen)) {
                this.choose(this.chips.get(Math.floorMod(i + by, this.chips.size())).title);
                return;
            }
        }
    }

    /** Page Up and Down. */
    void scrollView(int pages) {
        this.scrollGoal += pages * (this.y + this.h - this.listTop) * 0.85f;
    }

    private void choose(String title) {
        if (!title.equals(this.chosen)) {
            this.chosen = title;
            remembered = title;
            this.scroll = 0f;
            this.scrollGoal = 0f;
            this.stale = true;
            Minecraft.getInstance().getSoundManager().play(SimpleSoundInstance.forUI(SoundEvents.UI_BUTTON_CLICK, 1f));
        }
    }
}
