module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ["babel-preset-expo", { jsxImportSource: "nativewind" }],
      "nativewind/babel",
    ],
    plugins: ["react-native-reanimated/plugin"],
    // NativeWind 4 registers ImageBackground on startup even though the app
    // doesn't use it. Remove this override when css-interop drops that mapping.
    overrides: [{
      test: filename => /react-native-css-interop[\\/]dist[\\/]runtime[\\/]components\.js$/.test(filename),
      plugins: [({ types: t }) => ({
        name: "skip-deprecated-image-background-mapping",
        visitor: {
          ExpressionStatement(path) {
            const call = path.node.expression;
            if (!t.isCallExpression(call)) return;
            const [component] = call.arguments;
            if (t.isMemberExpression(component) &&
                t.isIdentifier(component.property, { name: "ImageBackground" })) {
              path.remove();
            }
          },
        },
      })],
    }],
  };
};
