package android.speech.tts;

import java.util.Collections;
import java.util.Locale;
import java.util.Set;

public class Voice {
    public Locale getLocale() { return Locale.JAPAN; }
    public boolean isNetworkConnectionRequired() { return false; }
    public Set<String> getFeatures() { return Collections.emptySet(); }
    public int getQuality() { return 0; }
    public String getName() { return ""; }
}
