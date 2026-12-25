package android.speech.tts;

import android.content.Context;
import android.os.Bundle;

import java.util.Collections;
import java.util.Locale;
import java.util.Set;

public class TextToSpeech {
    public static final int SUCCESS = 0;
    public static final int LANG_MISSING_DATA = -1;
    public static final int LANG_NOT_SUPPORTED = -2;
    public static final int QUEUE_ADD = 1;

    public interface OnInitListener {
        void onInit(int status);
    }

    public static class Engine {
        public static final String KEY_PARAM_VOLUME = "volume";
        public static final String KEY_FEATURE_NETWORK_SYNTHESIS = "networkTts";
        public static final String KEY_FEATURE_EMBEDDED_SYNTHESIS = "embeddedTts";
        public static final String KEY_FEATURE_NOT_INSTALLED = "notInstalled";
    }

    public int stopCount = 0;

    public TextToSpeech(Context c, OnInitListener l) { }
    public int stop() { stopCount++; return SUCCESS; }
    public void shutdown() { }
    public String getDefaultEngine() { return ""; }
    public int setLanguage(Locale loc) { return LANG_MISSING_DATA; }
    public int setOnUtteranceProgressListener(UtteranceProgressListener l) { return SUCCESS; }
    public Set<Voice> getVoices() { return Collections.emptySet(); }
    public int setVoice(Voice v) { return SUCCESS; }
    public int setSpeechRate(float r) { return SUCCESS; }
    public int speak(CharSequence text, int queueMode, Bundle params, String utteranceId) { return SUCCESS; }
}
