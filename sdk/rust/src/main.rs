use open_feature::{EvaluationContext, OpenFeature};
use open_feature_ofrep::{OfrepOptions, OfrepProvider};
use std::{env, time::Duration};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut options = OfrepOptions {
        base_url: env::var("OFREP_ENDPOINT")?,
        connect_timeout: Duration::from_millis(500),
        ..Default::default()
    };
    let auth = format!("Bearer {}", env::var("VERTILE_FLAGS_KEY")?);
    options.headers.insert("authorization", auth.parse()?);
    let provider = OfrepProvider::new(options).await?;
    let mut api = OpenFeature::singleton_mut().await;
    api.set_provider(provider).await;
    let client = api.create_client();
    let context = EvaluationContext::default().with_targeting_key("service");
    let result = client.get_bool_value("notes.create", Some(&context), None);
    let enabled = tokio::time::timeout(Duration::from_millis(700), result)
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or(false);
    println!("{enabled}");
    Ok(())
}
