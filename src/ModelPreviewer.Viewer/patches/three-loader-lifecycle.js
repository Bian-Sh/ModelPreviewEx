const addons = ['FBXLoader', 'GLTFLoader'];

function replaceOnce(source, anchor, replacement) {
  const start = source.indexOf(anchor);
  if (start < 0 || source.indexOf(anchor, start + anchor.length) >= 0) {
    throw new Error(`Three.js 加载器补丁与依赖版本不匹配：${anchor.trim().split('\n')[0]}`);
  }
  return source.slice(0, start) + replacement + source.slice(start + anchor.length);
}

export function threeLoaderLifecycle() {
  return {
    name: 'three-loader-lifecycle',
    enforce: 'pre',
    config: () => ({ optimizeDeps: { exclude: addons.map((name) => `three/addons/loaders/${name}.js`) } }),
    transform(code, id) {
      const loader = id.replaceAll('\\', '/').match(/\/three\/examples\/jsm\/loaders\/(FBXLoader|GLTFLoader)\.js(?:\?|$)/)?.[1];
      if (!loader) return;
      let source = code.replaceAll('\r\n', '\n');
      if (loader === 'FBXLoader') {
        // r185 的 FBX 同步解析器使用模块级临时变量，解析退出时不应再持有模型。
        const start = '\tparse( FBXBuffer, path ) {\n';
        const end = '\t\treturn new FBXTreeParser( textureLoader, this.manager ).parse( fbxTree );\n';
        const body = source.slice(source.indexOf(start) + start.length, source.indexOf(end) + end.length);
        source = replaceOnce(source, start + body + '\n\t}', start + '\n\t\ttry {\n' +
          body.replace(/^\t/gm, '\t\t') + '\n\t\t} finally {\n\t\t\tfbxTree = connections = sceneGraph = undefined;\n\t\t}\n\n\t}');
        const create = 'window.URL.createObjectURL( new Blob( [ array ], { type: type } ) )';
        source = replaceOnce(source, `return ${create};`, `const url = ${create};\n\t\t\tthis.manager.onPreviewBlobURL( url );\n\t\t\treturn url;`);
      } else {
        // 贴图解码失败或加载取消时也要撤销从 bufferView 生成的 URL。
        const cleanup = '\t\t\t// Clean up resources and configure Texture.\n\n' +
          '\t\t\tif ( isObjectURL === true ) {\n\n\t\t\t\tURL.revokeObjectURL( sourceURI );\n\n\t\t\t}\n\n';
        source = replaceOnce(source, cleanup, '');
        const end = '\t\t} );\n\n\t\tthis.sourceCache[ sourceIndex ] = promise;';
        source = replaceOnce(source, end, '\t\t} ).finally( function () {\n\n' +
          '\t\t\tif ( isObjectURL && typeof sourceURI === \'string\' ) URL.revokeObjectURL( sourceURI );\n\n' + end);
      }
      return { code: source, map: null };
    },
  };
}
