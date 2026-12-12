package dev.cubeutilityclient.hud;

import dev.cubeutilityclient.settings.model.Setting;
import dev.cubeutilityclient.settings.model.SettingsModel;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.client.Minecraft;

/**
 * The HUD editor's page on the Mods page: a button that opens the editor over the game, then
 * every part of the HUD by who draws it (Minecraft, Cube Utility, other mods), each with a switch
 * to show or hide it, and a way to put everything back.
 */
public final class HudSettings implements SettingsModel {
    private final List<Page> pages;

    private HudSettings(List<Page> pages) {
        this.pages = pages;
    }

    /**
     * @param openEditor opens the editor (only offered in a world)
     * @param changed called after Put everything back, so the page can show the new state
     */
    public static HudSettings create(Runnable openEditor, Runnable changed) {
        Minecraft minecraft = Minecraft.getInstance();
        boolean inWorld = minecraft.level != null && minecraft.player != null;
        float width = minecraft.getWindow().getGuiScaledWidth(), height = minecraft.getWindow().getGuiScaledHeight();
        List<Section> sections = new ArrayList<>();
        sections.add(new Section("", List.of(new Setting.Action("Edit your HUD",
                inWorld ? "Opens your HUD over the game. Drag anything on it to move it, scroll over it to make it bigger or smaller, and right-click it to hide "
                        + "it. Parts snap to the edges, the middle and each other; hold Alt to place one freely."
                        : "Join a world or a server first: the editor shows your HUD over the game, where you move things by dragging them.",
                () -> inWorld, "EDIT", openEditor))));

        List<Setting> vanilla = new ArrayList<>(), cubeUtility = new ArrayList<>(), others = new ArrayList<>();
        for (HudPart part : HudParts.all(width, height)) {
            Setting row = new Setting.Toggle(part.name, part.describe(), false, null, () -> !part.hidden(), on -> {
                part.setHidden(!on);
                HudParts.save();
            });
            switch (part.source) {
                case "Minecraft" -> vanilla.add(row);
                case "Cube Utility" -> cubeUtility.add(row);
                default -> others.add(row);
            }
        }
        if (!vanilla.isEmpty()) {
            sections.add(new Section("Minecraft", List.copyOf(vanilla)));
        }
        if (!cubeUtility.isEmpty()) {
            sections.add(new Section("Cube Utility", List.copyOf(cubeUtility)));
        }
        if (!others.isEmpty()) {
            sections.add(new Section("Other mods", List.copyOf(others)));
        }
        sections.add(new Section("Start over", List.of(new Setting.Action("Put everything back",
                "Every part goes back to where its mod puts it, at its own size, and shows again.", null, "RESET", () -> {
                    HudParts.resetAll(width, height);
                    changed.run();
                }))));
        return new HudSettings(List.of(new Page("", List.copyOf(sections))));
    }

    @Override
    public List<Page> pages() {
        return this.pages;
    }

    @Override
    public void save() {
        HudParts.save();
    }

    @Override
    public boolean complete() {
        return true;
    }
}
