package dev.cubeutilityclient.report;

import dev.cubeutilityclient.render.Fonts;
import dev.cubeutilityclient.render.LineIcon;
import dev.cubeutilityclient.render.Paint;
import dev.cubeutilityclient.render.QuadBatch;
import dev.cubeutilityclient.render.Rgb;
import dev.cubeutilityclient.render.SpaceTextures;
import dev.cubeutilityclient.screen.IconButton;
import dev.cubeutilityclient.screen.PillButton;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.FontDescription;

/**
 * The report site sign-in, from /sitereport login (or [Sign in] in chat): an email (or Passport
 * username) and a password, typed into a box that shows dots, so the password never sits in chat.
 * It goes only to CubeCraft (see {@link ReportSite}), and only the sign-in is kept, not the password.
 */
public final class SignInScreen extends Screen {
    private static final int TEXT = 0xE9EFEE, TEXT_2 = 0x9AABA9, TEXT_3 = 0x7E8F8D, GOLD = 0xE4C084, ROSE = 0xF2A3B4;

    private final Screen parent;
    private final Consumer<String> done;
    private final ReportSite site = ReportSite.get();
    private final long opened = System.nanoTime();
    private final ReportField login = ReportField.text("Email", 254);
    private final ReportField password = new ReportField("Password", 200, true, false, c -> true);
    private final ReportField code = new ReportField("6-digit code from your authenticator app", 12, false, false, c -> Character.isDigit(c) || c == ' ');
    /** Passport asked for the authenticator code. */
    private boolean askingCode;
    private boolean busy;
    private String message;
    private boolean wrongDetails;
    private PillButton primary, cancel;
    private IconButton close;

    // The layout, in screen pixels.
    private float g, s, px, py, pw, ph, pad, fieldH, gap, brandBase, titleBase, subtitleBase, fieldsTop, messageBase, hintBase, buttonsTop;

    public SignInScreen(Screen parent, Consumer<String> done) {
        super(Component.literal("Report site sign-in"));
        this.parent = parent;
        this.done = done;
    }

    private void layout() {
        this.g = this.minecraft.getWindow().getGuiScale();
        float w = this.width * this.g, h = this.height * this.g;
        this.s = Math.min(w / 1280f, h / 720f);
        float margin = Math.round(Math.max(12f, 28f * this.s));
        this.pad = Math.round(Math.max(16f, 28f * this.s));
        this.pw = Math.round(Math.min(w - 2f * margin, Math.max(360f, 520f * this.s)));
        this.fieldH = Math.round(Math.max(28f, 40f * this.s));
        this.gap = Math.round(Math.max(8f, 12f * this.s));
        float brand = Math.round(Math.max(9f, 11f * this.s));
        float title = Math.round(Math.max(32f, 44f * this.s));
        float subtitle = Math.round(Math.max(20f, 26f * this.s));
        float small = Math.max(10f, 12f * this.s);
        int fields = this.askingCode ? 1 : 2;
        float header = this.pad + brand + title + subtitle + Math.round(Math.max(14f, 20f * this.s));
        float body = fields * this.fieldH + (fields - 1) * this.gap;
        float lines = Math.round(Math.max(14f, 18f * this.s)) + small + Math.round(small * 1.6f) * 3f;
        float buttons = Math.round(Math.max(14f, 20f * this.s)) + this.buttonHeight();
        this.ph = Math.min(h - 2f * margin, header + body + lines + buttons + this.pad);
        this.px = Math.round((w - this.pw) / 2f);
        this.py = Math.round((h - this.ph) / 2f);
        this.brandBase = this.py + this.pad + brand;
        this.titleBase = this.brandBase + title;
        this.subtitleBase = this.titleBase + subtitle;
        this.fieldsTop = this.py + header;
        this.messageBase = Math.round(this.fieldsTop + body + Math.max(14f, 18f * this.s) + small * 0.8f);
        this.hintBase = Math.round(this.messageBase + small * 1.6f);
        this.buttonsTop = Math.round(this.py + this.ph - this.pad - this.buttonHeight());
    }

    private float buttonHeight() {
        return Math.round(Math.max(30f, 42f * this.s));
    }

    @Override
    protected void init() {
        this.layout();
        float size = Math.round(Math.max(30f, 38f * this.s));
        this.close = this.addRenderableWidget(new IconButton(LineIcon.CLOSE, Component.literal("Close"), this::onClose));
        this.close.place(Math.round(this.px + this.pw - this.pad - size), Math.round(this.py + this.pad), size, Math.round(size * 0.42f), this.g);
        FontDescription label = Fonts.label(Math.max(10f, 12f * this.s));
        float spacing = Math.max(1.5f, 2.2f * this.s);
        String action = this.askingCode ? "VERIFY" : "SIGN IN";
        this.primary = this.addRenderableWidget(new PillButton(PillButton.Kind.GOLD, Component.literal(action), action, false, this::submit));
        this.primary.place(Math.round(this.px + this.pad), this.buttonsTop, this.buttonHeight(), this.s, this.g, label, spacing);
        this.cancel = this.addRenderableWidget(new PillButton(PillButton.Kind.GLASS, Component.literal("Cancel"), "CANCEL", false, this::onClose));
        this.cancel.place(Math.round(this.primary.right() + Math.max(8f, 12f * this.s)), this.buttonsTop, this.buttonHeight(), this.s, this.g, label, spacing);
        if (!this.login.focused && !this.password.focused && !this.code.focused) {
            (this.askingCode ? this.code : this.login.isEmpty() ? this.login : this.password).focus();
        }
        this.updateTextInput();
    }

    /**
     * Starts or stops the window's text input, as Minecraft's own text boxes do. Without it the game
     * gets no typed characters at all (opening this screen from chat switched it off).
     */
    private void updateTextInput() {
        this.minecraft.onTextInputFocusChange(this, this.focused() != null);
    }

    // ------------------------------------------------------------------ actions

    private void submit() {
        if (this.busy) {
            return;
        }
        if (this.askingCode) {
            if (this.code.isEmpty()) {
                this.code.wrong = true;
                return;
            }
            this.busy = true;
            this.message = null;
            this.site.code(this.code.value()).whenComplete(this::answered);
            return;
        }
        if (this.login.isEmpty()) {
            this.login.wrong = true;
            this.focus(this.login);
            return;
        }
        if (this.password.value().isEmpty()) {
            this.password.wrong = true;
            this.focus(this.password);
            return;
        }
        this.busy = true;
        this.message = null;
        this.wrongDetails = false;
        this.site.signIn(this.login.value(), this.password.value()).whenComplete(this::answered);
    }

    private void answered(ReportSite.SignIn result, Throwable error) {
        this.busy = false;
        if (error != null) {
            this.message = ReportSite.message(error);
            return;
        }
        switch (result) {
            case ReportSite.SignIn.Done signedIn -> {
                this.password.set("");
                this.minecraft.gui.setScreen(this.parent);
                this.done.accept(signedIn.account());
            }
            case ReportSite.SignIn.NeedsCode needsCode -> {
                this.askingCode = true;
                this.password.set("");
                this.code.set("");
                this.message = needsCode.message();
                this.focus(this.code);
                this.rebuildWidgets();
            }
            case ReportSite.SignIn.Failed failed -> {
                this.message = failed.message();
                this.wrongDetails = failed.wrongDetails();
                if (failed.wrongDetails()) {
                    this.password.set("");
                    this.password.wrong = !this.askingCode;
                    this.focus(this.askingCode ? this.code : this.password);
                }
            }
        }
    }

    private void focus(ReportField field) {
        for (ReportField f : new ReportField[]{this.login, this.password, this.code}) {
            f.focused = f == field;
        }
        if (field != null) {
            field.focus();
        }
        this.setFocused(null);
        this.updateTextInput();
    }

    private ReportField focused() {
        return this.login.focused ? this.login : this.password.focused ? this.password : this.code.focused ? this.code : null;
    }

    @Override
    public void onClose() {
        this.password.set("");
        this.minecraft.gui.setScreen(this.parent);
    }

    // ------------------------------------------------------------------ drawing

    @Override
    public void extractBackground(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        super.extractBackground(graphics, mouseX, mouseY, a);
        Paint paint = new Paint(graphics);
        float k = this.appear();
        Paint.roundedRect(paint.solid(), this.px, this.py, this.pw, this.ph, 22f * this.s, 1f, Rgb.alpha(0x060B0C, 0.86f * k), Rgb.alpha(0xFFFFFF, 0.08f * k));
        paint.texture(SpaceTextures.HAZE, true).rect(this.px + this.pw * 0.18f, this.py - 120f * this.s, this.px + this.pw * 0.82f, this.py + 90f * this.s, Rgb.alpha(GOLD, 0.06f * k));
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        Paint paint = new Paint(graphics);
        float k = this.appear();
        float mx = mouseX * this.g, my = mouseY * this.g;
        float x = this.px + this.pad, maxW = this.pw - 2f * this.pad;
        paint.text("CUBE UTILITY CLIENT", Fonts.strong(Math.max(9f, 11f * this.s)), x, this.brandBase, Rgb.alpha(GOLD, k), Math.max(1.5f, 2.2f * this.s));
        paint.text("Report site sign-in", Fonts.title(Math.max(32f, 38f * this.s)), x, this.titleBase, Rgb.alpha(TEXT, k), 0f);
        FontDescription body = Fonts.label(Math.max(10f, 13f * this.s));
        String subtitle = this.askingCode ? "Passport asks for the code from your authenticator app." : "Your reports.cubecraft.net account, for /" + ReportCommand.NAME + ".";
        paint.text(fit(subtitle, body, maxW), body, x, this.subtitleBase, Rgb.alpha(TEXT_2, k), 0f);

        QuadBatch shapes = paint.solid();
        FontDescription value = Fonts.label(Math.max(11f, 14f * this.s));
        if (this.askingCode) {
            this.code.extract(paint, shapes, x, this.fieldsTop, maxW, this.fieldH, value, this.code.contains(mx, my), this.s, k);
        } else {
            this.login.extract(paint, shapes, x, this.fieldsTop, maxW, this.fieldH, value, this.login.contains(mx, my), this.s, k);
            this.password.extract(paint, shapes, x, this.fieldsTop + this.fieldH + this.gap, maxW, this.fieldH, value, this.password.contains(mx, my), this.s, k);
        }

        FontDescription small = Fonts.label(Math.max(10f, 12f * this.s));
        float lineGap = Math.round(Fonts.size(small) * 1.6f);
        List<String> lines = new ArrayList<>();
        List<Integer> colors = new ArrayList<>();
        if (this.busy) {
            add(lines, colors, "Signing in…", TEXT_2, small, maxW);
        } else if (this.message != null) {
            add(lines, colors, this.message, ROSE, small, maxW);
            if (this.wrongDetails) {
                add(lines, colors, "No account yet? Type /registerreports in chat on CubeCraft.", TEXT_2, small, maxW);
            }
        } else {
            add(lines, colors, "Made with /registerreports on CubeCraft. Forum accounts work too.", TEXT_3, small, maxW);
            add(lines, colors, "Only CubeCraft gets your password, and the game never keeps it.", TEXT_3, small, maxW);
        }
        float y = this.messageBase;
        for (int i = 0; i < lines.size() && y <= this.buttonsTop - lineGap * 0.4f; i++) {
            paint.text(lines.get(i), small, x, y, Rgb.alpha(colors.get(i), k), 0f);
            y += lineGap;
        }
        this.primary.active = !this.busy;
        super.extractRenderState(graphics, mouseX, mouseY, a);
    }

    private static void add(List<String> lines, List<Integer> colors, String text, int color, FontDescription font, float maxW) {
        for (String line : ReportField.wrap(text, font, maxW)) {
            lines.add(line);
            colors.add(color);
        }
    }

    private float appear() {
        float t = (System.nanoTime() - this.opened) / 1e9f;
        float k = Math.max(0f, Math.min(1f, t / 0.25f));
        return 1f - (1f - k) * (1f - k);
    }

    private static String fit(String text, FontDescription font, float maxWidth) {
        if (maxWidth <= 0f || Paint.measure(text, font, 0f) <= maxWidth) {
            return text;
        }
        String cut = text;
        while (!cut.isEmpty() && Paint.measure(cut + "…", font, 0f) > maxWidth) {
            cut = cut.substring(0, cut.length() - 1);
        }
        return cut.stripTrailing() + "…";
    }

    // ------------------------------------------------------------------ input

    @Override
    public boolean mouseClicked(MouseButtonEvent event, boolean doubleClick) {
        if (super.mouseClicked(event, doubleClick)) {
            return true;
        }
        float mx = (float) (event.x() * this.g), my = (float) (event.y() * this.g);
        if (this.askingCode) {
            this.focus(this.code.contains(mx, my) ? this.code : null);
        } else if (this.login.contains(mx, my)) {
            this.focus(this.login);
        } else if (this.password.contains(mx, my)) {
            this.focus(this.password);
        } else {
            this.focus(null);
        }
        return true;
    }

    @Override
    public boolean keyPressed(KeyEvent event) {
        if (event.isEscape()) {
            this.onClose();
            return true;
        }
        ReportField field = this.focused();
        if (event.isCycleFocus() && !this.askingCode) {
            this.focus(field == this.login ? this.password : this.login);
            return true;
        }
        if (event.isConfirmation() && (field != null || this.getFocused() == null)) {
            if (field == this.login) {
                this.focus(this.password);
            } else {
                this.submit();
            }
            return true;
        }
        if (field != null && field.keyPressed(event)) {
            return true;
        }
        if (field != null) {
            // Keys belong to the box while it has the keyboard: Right Shift is for capitals here.
            return true;
        }
        return super.keyPressed(event);
    }

    @Override
    public boolean charTyped(CharacterEvent event) {
        ReportField field = this.focused();
        if (field != null && !this.busy) {
            return field.charTyped(event);
        }
        return super.charTyped(event);
    }

    @Override
    public boolean isPauseScreen() {
        return false;
    }
}
