
const getEnergyUsage = (() => {

	const tokensPerWord = 1.33;
	const joulesPerToken = 50;

	const microwaveWatts = 1000;

	return function (words) {

		let tokens = words * tokensPerWord;

		let joules = tokens * joulesPerToken;

		let wh = joules / 3600;

		let kwh = wh / 1000;

		let carbon = kwh * 0.81;

		return {
			wh,
			minutes: wh * 60 / microwaveWatts,
			carbon,
		}
	}
})();

const CLASS_NAME = "gpt-tracker-toolbar";

// The prompt editor renders the draft as <p> elements; counting them would
// count every keystroke as a new message.
const PROMPT_SELECTOR = "#prompt-textarea, [contenteditable=\"true\"]";

function getBars () {
	return document.querySelectorAll("." + CLASS_NAME);
}

function getConversationId() {
	const match = window.location.pathname.match(/^\/c\/([^/]+)/);

	return match ? match[1] : null;
}

const addLoadListener = (() => {
	return function (callback) {
		if (document.readyState === "loading") {
			document.addEventListener("DOMContentLoaded", callback);
		} else {
			callback();
		}
	}
})()

const addChatChangeListener = (() => {

	const idChanged = (() => {

		let lastId = getConversationId();

		return function () {

			const currentId = getConversationId();

			if (currentId !== lastId) {
				lastId = currentId;
				return true;
			} else {
				return false;
			}
		}
	})()

	return function (callback) {
		const interval = setInterval(() => {
            if (idChanged()) {
                callback();
            }
        }, 250);

        // Return a function to stop checking when needed
        return () => clearInterval(interval);
	}
})()

function onChat () {
	return window.location.pathname.split("/")[1] === "c";
}

const setup = (() => {

	const findComposer = (() => {

		function isEditorVisible (editor) {
			const rect = editor.getBoundingClientRect();
			const style = window.getComputedStyle(editor);

			return rect.width > 0 && rect.height > 0 &&
				style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0"
		}

		return function () {
		
			const editors = document.querySelectorAll(
				"#prompt-textarea, " + 
				"textarea[data-testid*=\"prompt\"], " + 
				"[contenteditable=\"true\"][data-testid*=\"prompt\"], " + 
				"[contenteditable=\"true\"][role=\"textbox\"]"
			);

			for (const editor of editors) {
				if (!isEditorVisible(editor)) continue;

				const composer = editor.closest("form") ||
					editor.closest('[data-testid="composer"]') ||
					editor.parentElement;

				if (composer) return composer;

			}

			return null;
		}
	})();

	function deleteExistingBars () {
		const bars = getBars();

		for (const i of bars) i.remove();

		if (getBars().length > 0) throw new Error("failed to remove existing info bars");
	}

	function createNewBar () {
		const bar = document.createElement("div");
		bar.classList.add(CLASS_NAME);

		const info = document.createElement("span");
		info.textContent = "Is there a way to do this that uses less energy?"

		bar.append(info)

		return bar
	}

	function attatchBar(bar) {
		const composer = findComposer()

		if (composer == null) throw new Error("unable to find composer");

		composer.parentElement.insertBefore(bar, composer);
	}

	function handleNewBar() {
		const newBar = createNewBar();
		attatchBar(newBar);
	}

	function setup () {
		deleteExistingBars();
		handleNewBar();
	}

	function verifySetup () {
		if (getBars().length !== 1) return false;
		return true;
	}

	let latest = 0;

	return function () {

		latest ++;
		const thisSetup = latest;
		
		return new Promise((resolve, reject) => {
			function run () {

				if (thisSetup !== latest) return resolve(false);

				try {
					setup();					
					if (!verifySetup()) throw new Error("setup failed and idk why");
					
					resolve(thisSetup === latest);

				} catch (e) {
					setTimeout(run, 500)
				}
			}

			run();
		})
	}
})()

const update = (() => {

	function hash(str, seed = 0) {
		let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
		for (let i = 0; i < str.length; i++) {
			const ch = str.charCodeAt(i);
			h1 = Math.imul(h1 ^ ch, 2654435761);
			h2 = Math.imul(h2 ^ ch, 1597334677);
		}
		h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
		h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
		return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
	}

	function getBar () {
		const bars = getBars();

		if (bars.length !== 1) throw "found no or too many bars";

		return bars[0];
	}

	function removeEmojis(text) {
		return text
		.replace(/\p{Extended_Pictographic}/gu, '')
		.replace(/[\uFE0F\u200D]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	}

	const getMessages = (() => {

		const genObj = (content, id) => {
			return { content, id };
		}

		function getId (p) {

			const container = p.closest("[data-dil-source-message-id]");

			return container.getAttribute("data-dil-source-message-id");
		}

		return function getMessages () {

			let elements = [...document.querySelectorAll("p")];
			
			// Make sure that the prompt bar doesnt get counted
			elements = elements.filter(x => !x.closest(PROMPT_SELECTOR));

			// Make sure only chat responses get counted
			elements = elements.filter(x => x.closest("[data-dil-source-message-id]"));

			// Convert to objects with text content and ID
			elements = elements.map(x => genObj(x.textContent, getId(x)));

			// Filter out empty messages
			elements = elements.filter(x => x.content.length > 0);

			// Remove emojis
			elements.forEach(i => i.content = removeEmojis(i.content).trim());

			// Now put all of the p tags from one chat id together
			const messages = {};

			elements.forEach(i => {
				if (!messages[i.id]) messages[i.id] = "";
				messages[i.id] += i.content + " ";
			})

			const res = Object.keys(messages).map(x => genObj(messages[x], x));

			return res;
		}
	})();

	// Get the messages and word count for the chat
	const loadChat = (() => {
		const cache = {};

		return function loadChat (chatId) {
			if (cache[chatId] != null) return cache[chatId];
				
			cache[chatId] = chrome.storage.local.get(chatId)
					.then(result => result[chatId] ?? {});

			return cache[chatId];
		}
	})();
	
	function getChatChanged(words, messages) {
		let changed = false;

		for (const message of messages) {
			const key = message.id;
			const wordCount = message.content.split(" ").length;

			if (key in words && words[key] === wordCount) continue;

			words[key] = wordCount;
			changed = true;
		}

		return { changed, words };
	}

	function storeMessages (chatId, messages) {
		return loadChat(chatId)
			.then(words => getChatChanged(words, messages))
			.then(changed => {

				if (!changed.changed) return changed.words;
				
				const store = chrome.storage.local.set({ [chatId]: changed.words });

				return store.then(_ => changed.words);
			})
	}

	function countWords (words) {
		return Object.values(words).reduce((sum, count) => sum + count, 0);
	}

	function reportFailure (error) {
		console.error("GPT Tracker: failed to update energy usage", error);

		for (const bar of getBars()) {
			bar.textContent = "GPT Tracker malfunctioned: energy usage not updated (details in the DevTools console)";
		}
	}

	function update () {
		if (!onChat()) return Promise.resolve(false);

		// Captured once so a navigation mid-update cannot file this chat's
		// messages under the next chat's id.
		const chatId = getConversationId();

		if (chatId == null) return Promise.resolve(false);

		// Get all messages on screen
		const messages = getMessages();

		return storeMessages(chatId, messages)
			.then(words => {
				const energyData = getEnergyUsage(countWords(words));

				const bar = getBar();

				bar.textContent = `Energy Usage: ${(energyData.wh).toFixed(1)} watt hours, ${(energyData.minutes).toFixed(1)} minutes of microwave usage`;
			})
	}

	return function () {
		return update()
			.then(_ => true) // success
			.catch(e => {
				reportFailure(e);
				return false;
			})
	}
})()

const observer = (() => {
	function isIgnored(node) {
		if (!node) return false;
		// Handle text nodes by checking their parent element
		const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
		return el ? Boolean(el.closest(`.${CLASS_NAME}, ${PROMPT_SELECTOR}`)) : false;
	}

	function checkMutation (mutations) {
		const relevantMutations = mutations.filter((mutation) => {
			
			// 1. Check the target element (covers attribute & characterData changes)
			if (isIgnored(mutation.target)) {
				return false;
			}

			// 2. For childList changes, ensure not ALL added/removed nodes are ignored
			if (mutation.type === 'childList') {
				const changedNodes = [
				...mutation.addedNodes,
				...mutation.removedNodes
				];

				// If nodes were added/removed and EVERY single one is ignored, skip this mutation
				if (changedNodes.length > 0 && changedNodes.every(isIgnored)) {
					return false;
				}
			}

			return true;
		});

		return relevantMutations.length > 0;
	}

	function handleCallback(callback, cancelObserver) {
		if (!callback()) {
			cancelObserver();

			console.log("encountered an error, setting up and retrying in 1 second");
			setTimeout(setupThenUpdate, 1000);
		}
	}

	function createObserver (callback) {

		const observer = new MutationObserver((mutations) => {
			
			if (!checkMutation(mutations)) return;

			const cancel = _ => observer.disconnect();

			handleCallback(callback, cancel);
		});

		return observer;
	}

	return function (callback) {
		
		const observer = createObserver(callback);

		observer.observe(document.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			characterData: true
		});

		const cancel = _ => observer.disconnect();

		// Call once at the start
		handleCallback(callback, cancel);

		return () => observer.disconnect();
	}
})();

const setupThenUpdate = (() => {
	let stoppers = [];

	return function setupThenUpdate () {
		for (const i of stoppers) i();
		stoppers = [];

		setup().then(ok => {
			if (!ok) return;
			const stopper = observer(update);
			stoppers.push(stopper);
		});
	}	
})();


addLoadListener(setupThenUpdate);
addChatChangeListener(setupThenUpdate);

