use gogo_backend::app::{App, EmptyMigrator};
use loco_rs::cli;

#[tokio::main]
async fn main() -> loco_rs::Result<()> {
    cli::main::<App, EmptyMigrator>().await
}
