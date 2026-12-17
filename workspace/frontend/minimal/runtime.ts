export type RuntimeStatus = {
  node: boolean;
  python: boolean;
  pythonReady: boolean;
};

/** Which install steps are still required. An API that is already up does not
 * ask for Python again. */
export function runtimeGaps(
  status: RuntimeStatus | null,
  apiOnline: boolean,
) {
  if (!status) return { node: false, python: false, packages: false };
  return {
    node: !status.node,
    python: !apiOnline && !status.python,
    packages: !apiOnline && status.python && !status.pythonReady,
  };
}
