package pk.zahi.water;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZahiWidgetPlugin.class);
        keepCallAction(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        keepCallAction(intent);
        super.onNewIntent(intent);
    }

    /** A tap on the after-call notification: leave the request for the app to pick up. */
    private void keepCallAction(Intent intent) {
        if (intent == null || !intent.hasExtra("zw_act")) return;
        try {
            JSONObject o = new JSONObject();
            o.put("act", intent.getStringExtra("zw_act"));
            o.put("phone", intent.getStringExtra("zw_phone"));
            o.put("name", intent.getStringExtra("zw_name"));
            o.put("cid", intent.getStringExtra("zw_cid"));
            o.put("at", intent.getLongExtra("zw_at", 0));
            getSharedPreferences("CapacitorStorage", MODE_PRIVATE).edit().putString("zw_call_action", o.toString()).apply();
            intent.removeExtra("zw_act");
        } catch (Exception ignored) { }
    }
}
