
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

	function isInteger(value) {
		return /^\d+$/.test(value);
	}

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
		// Optional: clean up leftover variation selectors, zero-width joiners, and extra spaces
		.replace(/[\uFE0F\u200D]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	}

	function getMessages () {

		const elements = [...document.querySelectorAll("p")];

		return elements.map(x => removeEmojis(x.textContent)).filter(x => x.length > 0);
	}

	function getMessage (hash) {
		
		const idHash = getConversationId();

		const result = browser.storage.local.get(idHash + hash);

		return result;
	}

	function storeMessage (message) {

		const hashed = hash(message);

		const idHash = getConversationId();

		const key = idHash + hashed;

		let messageList = browser.storage.local.get(idHash + "list");

		return messageList.then(messageList => {
			if (messageList == null) messageList = "";

			messageList = messageList.split(",")

			messageList.push(key);

			messageList = messageList.join(",");

			const words = [...(message.matchAll(" "))].length + 1

			return Promise.all(
				browser.storage.local.set({ [idHash + "list"]: messageList }),
				browser.storage.local.set({ [key]: words })
			);
		})
	}

	const storeMessages = (() => {

		const caches = {};

		return function (messages) {
			const hashes = messages.map(x => hash(x))

			const chatId = getConversationId();

			if (caches[chatId] == null) caches[chatId] = new Set();
			const cache = caches[chatId];


			const promises = [];

			for (let i = 0; i < hashes.length; i ++) {

				promises.push(() => {
					const curHash = hashes[i];

					if (cache.has(curHash)) return Promise.resolve("cached");

					getMessage(curHash).then(res => {
						if (res != null) {
							cache.add(curHash);
							return Promsie.resolve("caching");
						}

						return storeMessage(messages[i]).then(_ => cache.add(curHash));
					})
				})
				
			}

			return Promise.all(promises);
		}
	})();

	function getWordCount () {
		const idHash = getConversationId();

		let messageList = browser.storage.local.get(idHash + "list");

		return messageList.then(messageList => {
			if (messageList == null) return console.log("no message list");

			messageList = messageList.split(",")

			let count = 0;

			for (const i of messageList) {

				if (i.length === 0) continue;

				const item = localStorage.getItem(i);

				if (item == null) {
					console.log("null key in message list")
					continue;
				}

				if (!isInteger(item)) {
					console.log("item not integer");
					continue;
				}

				count += (+item);

			}

			return count;
		});
	}

	return function () {

		if (!onChat()) return;

		// Get all messages on screen
		const messages = getMessages();

		storeMessages(messages);

		const words = getWordCount();

		words.then(words => getEnergyUsage(words))
			.then(energyData => {
				if (isNaN(energyData.wh) || isNaN(energyData.minutes) || isNaN(energyData.carbon)) energyData = {
					wh: 0,
					minutes: 0,
					carbon: 0,
				}

				const bar = getBar();

				bar.textContent = `Energy Usage: ${(energyData.wh).toFixed(1)} watt hours, ${(energyData.minutes).toFixed(1)} minutes of microwave usage`;
			})
		
	}
})()

const observer = (() => {
	function isIgnored(node) {
		if (!node) return false;
		// Handle text nodes by checking their parent element
		const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
		return el ? Boolean(el.closest(`.${CLASS_NAME}`)) : false;
	}

	return function (callback) {
		const observer = new MutationObserver((mutations) => {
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

			if (relevantMutations.length === 0) return;

			callback();
		});

		observer.observe(document.documentElement, {
			childList: true,
			subtree: true,
			attributes: true,
			characterData: true
		});

		// Call once at the start
		callback();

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

