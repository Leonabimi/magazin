package app.magazin.distribution;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Says whether this build can receive push notifications: Firebase needs
 * android/app/google-services.json at build time (it becomes the google_app_id
 * string). Without it, PushNotifications.register() would crash the app, so
 * native-push.ts asks here first.
 */
@CapacitorPlugin(name = "MagazinPushSetup")
public class PushSetupPlugin extends Plugin {
    @PluginMethod
    public void available(PluginCall call) {
        int id = getContext().getResources().getIdentifier("google_app_id", "string", getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("value", id != 0);
        call.resolve(ret);
    }
}
