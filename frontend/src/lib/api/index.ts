import "server-only";

// Връзката със сървъра — само на сървъра на Next.js (страници, Server Actions,
// Route Handlers). Браузърът никога не говори с Django и не вижда ключ.
export * from "./endpoints";
export * from "./venues";
export * from "./programme";
export * from "./tasks";
export * from "./map";
export * from "./deals";
export * from "./firmInquiries";
export * from "./inquiries";
export * from "./budget";
export * from "./people";
export * from "./partner";
export * from "./firmPage";
export * from "./coverage";
export * from "./reports";
export * from "./favourites";
export * from "./answers";
export { api } from "./client";
export type { ApiFailure, ApiResult, ApiSuccess, CacheMode } from "./core";
export type * from "./types";
