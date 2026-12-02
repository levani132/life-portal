package one.lifeportal.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // LP-130: serve the bundled web app by address (BundleWebViewClient).
        bridge.setWebViewClient(new BundleWebViewClient(bridge));
    }
}
