import { resolve } from 'path'
import { readFileSync } from 'fs'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// 构建期读取 package.json 版本号，注入到 renderer 全局变量 __APP_VERSION__
const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8'))

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload.ts'),
          // 启动窗口专用 preload：只负责在解码动画结束后通知主进程
          splash: resolve(__dirname, 'electron/splash-preload.ts')
        }
      }
    }
  },
  renderer: {
    root: 'src',
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
        '@shared': resolve(__dirname, 'src/shared')
      }
    },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_AUTHOR__: JSON.stringify(pkg.author),
      __APP_REPO_URL__: JSON.stringify('https://github.com/LuckkMaker/omni-link')
    },
    optimizeDeps: {
      // monaco-editor 的 `?worker` 导入需按源码处理，否则预打包阶段无法解析 worker 后缀
      exclude: ['monaco-editor']
    },
    build: {
      // 打包会把整个 out/ 放进 app.asar；必须清掉旧哈希产物，避免历次构建累积进安装包
      emptyOutDir: true,
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/index.html'),
          // 冷启动时的独立启动界面（纯静态页，无 React）
          splash: resolve(__dirname, 'src/splash.html')
        }
      }
    },
    plugins: [react()]
  }
})
