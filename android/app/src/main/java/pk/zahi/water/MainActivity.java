package pk.zahi.water;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZahiWidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
