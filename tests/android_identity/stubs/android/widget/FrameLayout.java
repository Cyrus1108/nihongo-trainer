package android.widget;

import android.content.Context;
import android.view.View;

public class FrameLayout extends View {
    public static class LayoutParams {
        public static final int MATCH_PARENT = -1;
        public LayoutParams(int w, int h) { }
    }
    public FrameLayout(Context c) { }
    public void addView(View v, LayoutParams lp) { }
}
