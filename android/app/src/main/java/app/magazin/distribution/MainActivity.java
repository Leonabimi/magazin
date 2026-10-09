package app.magazin.distribution;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Magazin's own native plugins (app-local, not from npm).
        registerPlugin(PrintPlugin.class);
        registerPlugin(FilesPlugin.class);
        registerPlugin(PushSetupPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
