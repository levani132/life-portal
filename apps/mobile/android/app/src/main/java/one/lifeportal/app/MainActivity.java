package one.lifeportal.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** LP-133: Health Connect's "why does this app want my data" opens the privacy policy. */
    private static final String SHOW_RATIONALE = "androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE";
    private static final String VIEW_USAGE = "android.intent.action.VIEW_PERMISSION_USAGE";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugins (LP-133: Health Connect), before Capacitor starts.
        registerPlugin(LpHealthPlugin.class);
        registerPlugin(LpLiveWorkoutPlugin.class);
        registerPlugin(LpOutboxPlugin.class);
        registerPlugin(LpDisplayPlugin.class);
        registerPlugin(LpShutterPlugin.class);
        registerPlugin(LpBarcodePlugin.class);
        registerPlugin(LpCameraPlugin.class);
        registerPlugin(LpCameraPreviewPlugin.class);
        registerPlugin(LpPushPlugin.class);
        registerPlugin(LpSharePlugin.class);
        registerPlugin(LpWidgetsPlugin.class);
        super.onCreate(savedInstanceState);
        // LP-130: serve the bundled web app by address (BundleWebViewClient).
        bridge.setWebViewClient(new BundleWebViewClient(bridge));
        showPrivacyIfAsked(getIntent());
        forwardLiveWorkoutAction(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        showPrivacyIfAsked(intent);
        forwardLiveWorkoutAction(intent);
    }

    /** LP-136: the workout notification's tap or button, handed to the web app. */
    private void forwardLiveWorkoutAction(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_ACTION);
        LpLiveWorkoutPlugin plugin = LpLiveWorkoutPlugin.Companion.getInstance();
        if (action != null && plugin != null) plugin.emit(action, intent.getStringExtra(LpLiveWorkoutPlugin.EXTRA_SESSION));
    }

    private void showPrivacyIfAsked(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (SHOW_RATIONALE.equals(action) || VIEW_USAGE.equals(action)) {
            bridge.getWebView().post(() -> bridge.getWebView().loadUrl(bridge.getLocalUrl() + "/privacy"));
        }
    }

    /** While a camera is open, the volume keys (and a camera key) take the photo instead. */
    @Override
    public boolean dispatchKeyEvent(android.view.KeyEvent event) {
        int code = event.getKeyCode();
        if (LpShutterPlugin.getActive()
            && (code == android.view.KeyEvent.KEYCODE_VOLUME_UP
                || code == android.view.KeyEvent.KEYCODE_VOLUME_DOWN
                || code == android.view.KeyEvent.KEYCODE_CAMERA)) {
            if (event.getAction() == android.view.KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) LpShutterPlugin.fire();
            return true;
        }
        return super.dispatchKeyEvent(event);
    }
}
