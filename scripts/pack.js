const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');

try {
	const nativeDllPath = path.resolve(rootDir, 'native', 'wasapi_visualizer.dll');
	if (!fs.existsSync(nativeDllPath)) {
		console.log('[0/3] compile native wasapi_visualizer.dll');
		try {
			execSync('npm run build:native', { cwd: rootDir, stdio: 'inherit' });
		} catch (e) {
			console.warn('Native DLL build skipped or failed', e?.message);
		}
	}

	console.log('[1/3] npm run build');
	execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });

	console.log('[2/3] pack RefinedNowPlayingNext.plugin');
	const pluginFile = path.resolve(rootDir, 'RefinedNowPlayingNext.plugin');
	const zipFile = path.resolve(rootDir, 'RefinedNowPlayingNext.zip');

	if (fs.existsSync(zipFile)) fs.unlinkSync(zipFile);
	if (fs.existsSync(pluginFile)) fs.unlinkSync(pluginFile);

	const distDir = path.resolve(rootDir, 'dist');
	execSync(`powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path '${distDir}\\*' -DestinationPath '${zipFile}' -Force"`, { stdio: 'ignore' });
	fs.renameSync(zipFile, pluginFile);

	const betterncmPluginsDir = 'C:\\betterncm\\plugins';
	try {
		if (!fs.existsSync(betterncmPluginsDir)) {
			fs.mkdirSync(betterncmPluginsDir, { recursive: true });
		}
		fs.copyFileSync(pluginFile, path.join(betterncmPluginsDir, 'RefinedNowPlayingNext.plugin'));
	} catch (e) {}

	const sizeKB = (fs.statSync(pluginFile).size / 1024).toFixed(2);
	console.log(`[3/3] done (${sizeKB} KB) -> ${pluginFile}`);
} catch (error) {
	console.error('Build failed', error);
	process.exit(1);
}
