const { execFile } = require('child_process');
const { promisify } = require('util');
const { setTimeout: delay } = require('timers/promises');
const { pathToFileURL } = require('url');
const path = require('path');
const { marked } = require('marked');
const fs = require('fs-extra');
const os = require('os');
const exiftoolBinary = require('dist-exiftool');

const CONTENT_PLACEHOLDER = '[!!CONTENT_HERE!!]';
const SOURCE_DIRECTORY = 'src/';
const OUTPUT_DIRECTORY = 'dist/';
const HTML_OUTPUT_PATH = OUTPUT_DIRECTORY + 'index.html';

const PDF_OUTPUT_PATH = OUTPUT_DIRECTORY + 'mjwcv.pdf';
const PDF_METADATA = {
    Title: 'Curriculum Vitae - Mark Webb',
    Author: 'Mark Webb (mark@summerhousesoftware.co.uk)',
    Subject: 'An overview of Mark\'s skills, experience and education',
    Keywords: 'contract, cv, developer, resume, software, work'
}

async function clean() {
    console.log('cleaning output');
    await fs.rm(OUTPUT_DIRECTORY, {recursive:true, force:true});
    await fs.mkdir(OUTPUT_DIRECTORY);
}

async function generateHtml() {
    console.log('generating HTML from markdown');
    const markdownContent = await fs.readFile(SOURCE_DIRECTORY + 'index.content.md', {encoding:'utf8'});
    const htmlContent = marked(markdownContent);
    const htmlTemplate = await fs.readFile(SOURCE_DIRECTORY + 'index.template.html', {encoding:'utf8'});
    const htmlOutput = htmlTemplate
        .replace(CONTENT_PLACEHOLDER, () => htmlContent)
        .replace('<h2 class="print-break">', '<section class="print-last-page"><h2 class="print-break">')
        .replace('</footer>', '</footer></section>');
    await fs.writeFile(HTML_OUTPUT_PATH, htmlOutput);
    console.log('saved ' + HTML_OUTPUT_PATH);
}

async function copyAssets(){
    console.log('copying assets');
    await fs.copy(SOURCE_DIRECTORY + 'assets', OUTPUT_DIRECTORY + 'assets');
    await fs.copy(SOURCE_DIRECTORY + 'assets/icons/favicon/favicon.ico', OUTPUT_DIRECTORY + 'favicon.ico');
    console.log('copied ' + SOURCE_DIRECTORY + 'assets to ' + OUTPUT_DIRECTORY + 'assets');
}

async function generatePDF() {
    await installFontsLocally();

    const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'cv-print-'));
    try {
        const printHtmlPath = path.join(temporaryDirectory, 'index.html');
        const temporaryPdfPath = path.join(temporaryDirectory, 'mjwcv.pdf');
        const assetsUrl = pathToFileURL(path.resolve(OUTPUT_DIRECTORY, 'assets') + path.sep).href;
        const html = await fs.readFile(HTML_OUTPUT_PATH, 'utf8');
        const printHtml = html
            .replace(/(href|src)="\/assets\//g, '$1="' + assetsUrl)
            .replace(assetsUrl + 'print.css', assetsUrl + 'print-pdf.css');
        await fs.writeFile(printHtmlPath, printHtml);

        const browser = process.env.CHROMIUM_BIN || 'chromium';
        const args = [
            '--headless',
            '--no-pdf-header-footer',
            '--allow-file-access-from-files',
            '--user-data-dir=' + path.join(temporaryDirectory, 'profile'),
            '--print-to-pdf=' + temporaryPdfPath,
            pathToFileURL(printHtmlPath).href
        ];
        if (process.env.CHROMIUM_NO_SANDBOX === '1') {
            args.unshift('--no-sandbox');
        }
        await promisify(execFile)(browser, args, { timeout: 60000 });
        await waitForPdf(temporaryPdfPath);
        await updateMetadata(temporaryPdfPath, PDF_METADATA);
        await fs.move(temporaryPdfPath, PDF_OUTPUT_PATH);
        console.log('saved PDF to ' + PDF_OUTPUT_PATH);
    } finally {
        await fs.rm(temporaryDirectory, { recursive: true, force: true, maxRetries: 10 });
    }
}

async function installFontsLocally() {
    if(os.platform() === 'linux') {
        const fontPath = path.join(SOURCE_DIRECTORY, 'assets', 'fonts')
        const installPath = path.join(os.homedir(), '.fonts', 'truetype');
        if(!fs.existsSync(installPath)) {
            await fs.mkdir(installPath, {recursive:true});
        }
        await fs.copy(fontPath, installPath);
    }
}

async function waitForPdf(filePath) {
    // On Windows the browser launcher can exit before Chromium writes the PDF.
    const deadline = Date.now() + (process.platform === 'win32' ? 15000 : 0);
    do {
        const pdf = await fs.readFile(filePath).catch(error => {
            if (error.code !== 'ENOENT') {
                throw error;
            }
        });
        if (pdf && pdf.subarray(0, 5).toString() === '%PDF-' &&
            pdf.subarray(-32).toString().trimEnd().endsWith('%%EOF')) {
            return;
        }
        if (Date.now() < deadline) {
            await delay(100);
        }
    } while (Date.now() < deadline);
    throw new Error('Chromium did not produce a complete PDF');
}

async function updateMetadata(filePath, metadata) {
    const tags = Object.entries(metadata).map(([tag, value]) => '-' + tag + '=' + value);
    const env = { ...process.env, LC_ALL: 'C' };
    await promisify(execFile)(exiftoolBinary, ['-overwrite_original', ...tags, filePath], {
        env,
        timeout: 30000
    });
    console.log('updated metadata for ' + filePath);
}

async function build() {
    
    await clean();
    
    await generateHtml();

    await copyAssets();

    await generatePDF()
}

(async () => {
    try{
        await build();
    } catch (ex) {
        console.error(ex);
        process.exitCode = 1;
    }
})();