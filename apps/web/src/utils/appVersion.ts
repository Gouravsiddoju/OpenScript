declare const __OPENSCRIPT_APP_VERSION__: string | undefined;

export const CLIENT_APP_VERSION: string =
  typeof __OPENSCRIPT_APP_VERSION__ === 'string' && __OPENSCRIPT_APP_VERSION__
    ? __OPENSCRIPT_APP_VERSION__
    : '0.3.0';
