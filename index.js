
require('dotenv').config();
const { chromium } = require('playwright');
const fs = require('fs');

const CONFIG = {
  jobBoardUrl: 'https://wellfound.com/jobs?roles[]=Full+Stack+Engineer&roles[]=Software+Engineer',
  keywords: ['React', 'Node', 'Tailwind', 'Material', 'C++'], 
  noteTemplate: `Hi there,\n\nI'm a Full-Stack Engineer specializing in React, Node.js, and modern CSS frameworks like Tailwind and Material UI. In my recent work, I've built and managed a custom enterprise CMS and developed robust financial data reporting portals with automated CI/CD pipelines.\n\nI noticed this opening and believe my experience in scaling production platforms aligns perfectly with what your team is building. I'd love to connect and discuss how I can contribute.\n\nBest regards,\nHritik Sharma`,
  maxApplications: 10,
};

async function runAutoApply() {
 const browser = await chromium.launch({ headless: true });
  
  const contextOptions = {};
  if (fs.existsSync('state.json')) {
    contextOptions.storageState = 'state.json';
    console.log('Found existing session state. Loading...');
  }
  
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  
  try {
    console.log('Navigating to Wellfound login...');
    await page.goto('https://wellfound.com/login', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000); 
    
    if (page.url().includes('login')) {
      console.log('On login page, waiting for input fields...');
      const emailSelector = 'input[type="email"], input[name="user[email]"]';
      await page.waitForSelector(emailSelector, { timeout: 10000 }).catch(() => null);
      
      const emailInput = await page.$(emailSelector);
      if (emailInput) {
        console.log('Logging in with credentials from .env...');
        await emailInput.fill(process.env.WELLFOUND_EMAIL);
        
        const passwordInput = await page.$('input[type="password"], input[name="user[password]"]');
        await passwordInput.fill(process.env.WELLFOUND_PASSWORD);
        
        const loginBtn = await page.$('input[type="submit"], button[type="submit"]');
        await loginBtn.click();
        
        console.log('Waiting 15 seconds for potential Captcha/Cloudflare check...');
        await page.waitForTimeout(15000);
        
        await context.storageState({ path: 'state.json' });
        console.log('Session saved to state.json.');
      }
    }

    console.log('Navigating to job search feed...');
    await page.goto(CONFIG.jobBoardUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(5000); 

    // Scroll a few times to load plenty of jobs into the DOM
    console.log('Scrolling to load job links...');
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => window.scrollBy(0, 1000));
      await page.waitForTimeout(2000);
    }

    // Extract all job URLs from the anchor tags you identified
    const jobLinks = await page.$$eval('a[href^="/jobs/"]', links => 
      links.map(a => a.getAttribute('href'))
    );

    // Deduplicate and filter to ensure they are actual job listing URLs
    const uniqueJobUrls = [...new Set(jobLinks.filter(href => href.match(/^\/jobs\/\d+/)))];
    console.log(`Extracted ${uniqueJobUrls.length} unique job listings to review.`);

    let appliedCount = 0;

    // Visit each job page directly
    for (const urlPath of uniqueJobUrls) {
      if (appliedCount >= CONFIG.maxApplications) break;

      const fullJobUrl = `https://wellfound.com${urlPath}`;
      console.log(`\nChecking job: ${fullJobUrl}`);
      
      await page.goto(fullJobUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000); // Give the details page time to render

      const pageText = await page.innerText('body').catch(() => '');
      
      const matchesStack = CONFIG.keywords.some(kw => 
        pageText.toLowerCase().includes(kw.toLowerCase())
      );

      if (!matchesStack) {
        console.log('  -> Skipped: Did not match keywords.');
        continue;
      }

      console.log('  -> Keywords matched! Looking for Apply button...');

      // Find the exact Apply button (filtering out "Applied" status)
      const buttons = await page.$$('button');
      let applyBtn = null;
      
      for (const btn of buttons) {
        const text = await btn.innerText();
        if (['Apply', 'Quick Apply', 'Easy Apply'].includes(text.trim())) {
          applyBtn = btn;
          break;
        }
      }

      if (applyBtn) {
        await applyBtn.click();
        await page.waitForTimeout(2000); // Wait for the application modal to pop up

        const noteArea = await page.$('textarea[name="note"], textarea[placeholder*="note"], textarea');
        if (noteArea) {
          await noteArea.fill(CONFIG.noteTemplate);
          await page.waitForTimeout(1000);
        }

        const submitBtn = await page.$('button[type="submit"]:has-text("Send Application"), button:has-text("Submit Application")');
        if (submitBtn) {
          await submitBtn.click();
          console.log('  -> Successfully applied!');
          appliedCount++;
          await page.waitForTimeout(3000);
        } else {
          console.log('  -> Skipped: Requires complex manual questionnaire.');
        }
      } else {
         console.log('  -> Skipped: Already applied or button not found.');
      }
    }
    
    console.log(`\nScript finished. Total applied: ${appliedCount}`);
  } catch (error) {
    console.error('An error occurred:', error);
  } finally {
    await browser.close();
  }
}

runAutoApply();
