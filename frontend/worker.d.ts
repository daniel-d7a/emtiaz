export interface WorkerAssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: WorkerAssetsBinding;
  API_ORIGIN?: string;
  BACKEND_URL?: string;
  VITE_API_URL?: string;
}

declare const worker: {
  fetch(request: Request, env: WorkerEnv): Promise<Response>;
};

export default worker;
