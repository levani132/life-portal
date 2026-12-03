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
        super.onCreate(savedInstanceState);
        // LP-130: serve the bundled web app by address (BundleWebViewClient).
        bridge.setWebViewClient(new BundleWebViewClient(bridge));
        showPrivacyIfAsked(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        showPrivacyIfAsked(intent);
    }

    private void showPrivacyIfAsked(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (SHOW_RATIONALE.equals(action) || VIEW_USAGE.equals(action)) {
            bridge.getWebView().post(() -> bridge.getWebView().loadUrl(bridge.getLocalUrl() + "/privacy"));
        }
    }
}
