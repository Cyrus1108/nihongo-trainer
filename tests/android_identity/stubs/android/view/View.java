package android.view;

public class View {
    public static final int IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS = 8;
    public interface OnApplyWindowInsetsListener {
        WindowInsets onApplyWindowInsets(View v, WindowInsets in);
    }
    public void setBackgroundColor(int color) { }
    public void setImportantForAutofill(int mode) { }
    public void setPadding(int l, int t, int r, int b) { }
    public void setOnApplyWindowInsetsListener(OnApplyWindowInsetsListener l) { }
}
