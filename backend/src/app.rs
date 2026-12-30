use std::path::Path;

use async_trait::async_trait;
use axum::Router as AxumRouter;
use loco_rs::{
    app::{AppContext, Hooks},
    bgworker::Queue,
    boot::{BootResult, StartMode, create_app},
    config::Config,
    controller::AppRoutes,
    environment::Environment,
    task::{Task, TaskInfo, Tasks, Vars},
    Result,
};
pub use migration::Migrator;

use crate::{
    common::error::{method_not_allowed_handler, not_found_handler},
    controllers,
    domain::simulator::{simulator_auto_advance_secs, simulator_enabled, spawn_auto_advance_worker},
    fixtures,
};

pub struct SeedTask;

#[async_trait]
impl Task for SeedTask {
    fn task(&self) -> TaskInfo {
        TaskInfo {
            name: "seed".to_string(),
            detail: "Seed idempotent Lagos drivers and demo rider accounts".to_string(),
        }
    }

    async fn run(&self, app_context: &AppContext, _vars: &Vars) -> Result<()> {
        fixtures::seed::seed_all(&app_context.db).await?;
        Ok(())
    }
}

pub struct App;

#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    fn app_version() -> String {
        format!("{} ({})", env!("CARGO_PKG_VERSION"), option_env!("BUILD_SHA").unwrap_or("dev"))
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        create_app::<Self, Migrator>(mode, environment, config).await
    }

    fn routes(ctx: &AppContext) -> AppRoutes {
        let mut routes = AppRoutes::empty()
            .prefix("/api/v1")
            .add_route(controllers::health::routes())
            .add_route(controllers::auth::routes())
            .add_route(controllers::locations::routes())
            .add_route(controllers::fares::routes())
            .add_route(controllers::rides::routes())
            .add_route(controllers::shares::routes());
        if simulator_enabled(&ctx.config) {
            routes = routes.add_route(controllers::dev::routes());
        }
        routes
    }

    async fn after_routes(router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        let interval_secs = simulator_auto_advance_secs(&ctx.config);
        if simulator_enabled(&ctx.config) && interval_secs > 0 {
            spawn_auto_advance_worker(ctx.db.clone(), interval_secs);
        }
        let uploads_dir = controllers::auth::uploads_dir();
        if let Err(err) = std::fs::create_dir_all(&uploads_dir) {
            tracing::warn!(error = %err, path = %uploads_dir.display(), "failed to create uploads directory");
        }
        Ok(router
            .nest_service("/uploads", tower_http::services::ServeDir::new(uploads_dir))
            .fallback(not_found_handler)
            .method_not_allowed_fallback(method_not_allowed_handler))
    }

    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }

    fn register_tasks(tasks: &mut Tasks) {
        tasks.register(SeedTask);
    }

    async fn truncate(_ctx: &AppContext) -> Result<()> {
        Ok(())
    }

    async fn seed(ctx: &AppContext, _base: &Path) -> Result<()> {
        fixtures::seed::seed_all(&ctx.db).await?;
        Ok(())
    }
}
