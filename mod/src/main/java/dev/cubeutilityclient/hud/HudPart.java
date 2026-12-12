package dev.cubeutilityclient.hud;

/**
 * One thing on the HUD the player can move, resize or hide: a part of Minecraft's own HUD (the
 * hotbar, the scoreboard, chat...), one of Cube Utility's widgets, or what another mod draws.
 * Positions and sizes are in GUI units.
 */
public abstract class HudPart {
    /** Stays the same between starts: "minecraft:scoreboard", "keycps:hud", "cubeutility:widget/timer". */
    public final String key;
    public final String name;
    /** Who draws it: Minecraft, or the mod's name. */
    public final String source;

    HudPart(String key, String name, String source) {
        this.key = key;
        this.name = name;
        this.source = source;
    }

    /** Where it shows right now (or would, when it's hidden or has nothing to show), or null if that's unknown. */
    abstract Rect shown(float width, float height);

    /** It drew something in the last frame. */
    abstract boolean live();

    public abstract boolean hidden();

    public abstract void setHidden(boolean hidden);

    /** 1 is the size its mod draws it at. */
    abstract float scale();

    abstract void setScale(float scale);

    float minScale() {
        return 0.5f;
    }

    float maxScale() {
        return 2.5f;
    }

    /** Puts its top-left corner at a point, keeping its size, and remembers it relative to the nearest corner, edge or centre. */
    abstract void moveTo(float left, float top, float width, float height);

    /** Back where its mod puts it, at its own size, showing. */
    abstract void reset();

    /** Nothing about it was changed. */
    public abstract boolean isDefault();

    /** Shown in the editor and on the Mods page: it's on screen, was seen before, or is always worth showing. */
    abstract boolean listed();

    /** Moved away from where its mod puts it. */
    abstract boolean moved();

    /** What the Mods page says about it, under its name: where it is and how big. */
    public String describe() {
        int percent = Math.round(this.scale() * 100f);
        String where = this.moved() ? "Moved" : "Where " + this.source + " puts it";
        return percent == 100 ? where + "." : where + ", at " + percent + "% size.";
    }
}
