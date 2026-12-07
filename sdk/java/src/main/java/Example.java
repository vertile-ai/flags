import com.google.common.collect.ImmutableList;
import com.google.common.collect.ImmutableMap;
import dev.openfeature.contrib.providers.ofrep.OfrepProvider;
import dev.openfeature.contrib.providers.ofrep.OfrepProviderOptions;
import dev.openfeature.sdk.ImmutableContext;
import dev.openfeature.sdk.OpenFeatureAPI;
import java.time.Duration;

public class Example {
    public static void main(String[] args) throws Exception {
        var options = OfrepProviderOptions.builder()
            .baseUrl(System.getenv("OFREP_ENDPOINT"))
            .headers(ImmutableMap.of("Authorization",
                ImmutableList.of("Bearer " + System.getenv("VERTILE_FLAGS_KEY"))))
            .requestTimeout(Duration.ofMillis(1500))
            .build();
        var api = OpenFeatureAPI.getInstance();
        try {
            api.setProviderAndWait(OfrepProvider.constructProvider(options));
            System.out.println(api.getClient().getBooleanValue(
                "notes.create", false, new ImmutableContext("service")));
        } finally {
            api.shutdown();
        }
    }
}
