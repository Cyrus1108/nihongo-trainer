package android.view;

import android.graphics.Insets;

public class WindowInsets {
    public static final WindowInsets CONSUMED = new WindowInsets();
    public static final class Type {
        public static int systemBars() { return 1; }
        public static int displayCutout() { return 2; }
        public static int ime() { return 4; }
    }
    public Insets getInsets(int typeMask) { return new Insets(); }
}
