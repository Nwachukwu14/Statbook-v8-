// --- Global State ---
let gameState = {
    homeTeam: { name: 'HOME', score: 0, players: {} },
    awayTeam: { name: 'AWAY', score: 0, players: {} },
    shotHistory: [], 
    lastAction: null
};

let pendingStatAction = null; // { team, player, points? }
let canvas, ctx;
let lastTapTime = 0, tapTimeout = null;

// Constants for Court Ratios
const COURT_W = 50; 
const COURT_H = 47;

// --- Initialization ---
window.addEventListener('DOMContentLoaded', () => {
    loadGameState();
    // If game is already running, jump to scoring page
    if (gameState.homeTeam.players && Object.keys(gameState.homeTeam.players).length > 0) {
        showPage('scoringPage');
    }
});

// --- Navigation ---
function showPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const activePage = document.getElementById(pageId);
    if(activePage) activePage.classList.add('active');

    // Trigger specific updates based on page
    if (pageId === 'scoringPage') updateScoringDisplay();
    if (pageId === 'statsPage') updateStatsTracker();
    if (pageId === 'boxscorePage') updateBoxScore();
    if (pageId === 'shotGalleryPage') {
        document.getElementById('homeTeamTitle').textContent = gameState.homeTeam.name;
        document.getElementById('awayTeamTitle').textContent = gameState.awayTeam.name;
        document.getElementById('playerTeamTitle').textContent = gameState.homeTeam.name;
        document.getElementById('playerTeamTitle2').textContent = gameState.awayTeam.name;
        drawMiniShotMap('homeMiniMap', 'home');
        drawMiniShotMap('awayMiniMap', 'away');
        initializePlayerButtons();
    }
}

// --- Setup & Game Management ---
function addPlayer(team) {
    const container = document.getElementById(team === 'home' ? 'homePlayers' : 'awayPlayers');
    const div = document.createElement('div');
    div.className = 'player-item';
    div.innerHTML = `<input type="text" class="${team}-player" placeholder="Player Name"> 
                     <button class="btn btn-danger" onclick="this.parentElement.remove()" style="padding: 8px;">X</button>`;
    container.appendChild(div);
}

function startGame() {
    const hName = document.getElementById('homeTeamName').value || 'HOME';
    const aName = document.getElementById('awayTeamName').value || 'AWAY';
    
    // Harvest Players
    const hPlayers = Array.from(document.querySelectorAll('.home-player')).map(i => i.value.trim()).filter(x => x);
    const aPlayers = Array.from(document.querySelectorAll('.away-player')).map(i => i.value.trim()).filter(x => x);

    if (hPlayers.length === 0 || aPlayers.length === 0) return alert("Add at least one player per team.");

    // Init State
    gameState = {
        homeTeam: { name: hName, score: 0, players: {} },
        awayTeam: { name: aName, score: 0, players: {} },
        shotHistory: [],
        lastAction: null
    };

    const initStats = () => ({ 
        points: 0, fgm: 0, fga: 0, pm3: 0, pa3: 0, oreb: 0, dreb: 0, ast: 0, fouls: 0, ftm: 0, fta: 0, stl: 0, blk: 0 
    });

    hPlayers.forEach(p => gameState.homeTeam.players[p] = initStats());
    aPlayers.forEach(p => gameState.awayTeam.players[p] = initStats());

    saveGameState();
    showPage('scoringPage');
}

function resetGame() {
    if(confirm("Reset entire game? Data will be lost.")) {
        localStorage.removeItem('basketballGame');
        location.reload();
    }
}

// --- Interaction: Modals & Canvas ---

function setupCanvas() {
    canvas = document.getElementById('shotCanvas');
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    
    // Draw initial court
    drawCourt(ctx, canvas.width, canvas.height);
    
    // Remove old listeners to prevent duplicates if called multiple times
    const newCanvas = canvas.cloneNode(true);
    canvas.parentNode.replaceChild(newCanvas, canvas);
    canvas = newCanvas;
    ctx = canvas.getContext('2d');
    
    drawCourt(ctx, canvas.width, canvas.height); // Redraw on new node
    canvas.addEventListener('click', handleCourtClick);
}

function drawCourt(context, w, h) {
    context.clearRect(0, 0, w, h);
    
    // Background
    context.fillStyle = '#1e5f8c'; 
    context.fillRect(0, 0, w, h);
    
    // Lines
    context.lineWidth = 2;
    context.strokeStyle = 'white';

    const scale = w / COURT_W; 
    const s = (v) => v * scale;
    const centerX = w / 2;

    // 1. Paint (Key) - 16ft wide
    context.strokeRect(centerX - s(8), 0, s(16), s(19));

    // 2. 3-Point Line
    // Sides (straight) - 3ft from sideline, 14ft long
    context.beginPath();
    context.moveTo(s(3), 0); context.lineTo(s(3), s(14));
    context.moveTo(w - s(3), 0); context.lineTo(w - s(3), s(14));
    context.stroke();

    // Arc - Radius 23.75ft from Hoop Center
    // Hoop Center is 4ft from baseline (0 in our Y, but logically 4ft down)
    // Actually in this view, 0 is the baseline under the hoop.
    // Hoop is at (centerX, s(4))
    const hoopY = s(4);
    
    context.beginPath();
    // Arc logic matches the straight lines
    context.arc(centerX, hoopY, s(23.75), 0.38, Math.PI - 0.38); 
    context.stroke();

    // 3. Hoop & Backboard
    context.beginPath();
    context.arc(centerX, hoopY, s(0.75), 0, Math.PI * 2); // Rim
    context.stroke();
    
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(centerX - s(3), hoopY - s(1)); // slightly offset for visual
    context.lineTo(centerX + s(3), hoopY - s(1));
    context.stroke();
    context.lineWidth = 2;
}

function isThreePointer(x, y, w) {
    const scale = w / COURT_W;
    const s = (v) => v * scale;
    const centerX = w / 2;
    const hoopY = s(4);

    // Corner 3 Logic
    if (y < s(14)) {
        return (x < s(3) || x > w - s(3));
    }
    
    // Arc Logic
    const dist = Math.sqrt(Math.pow(x - centerX, 2) + Math.pow(y - hoopY, 2));
    return dist > s(23.75);
}

function handleCourtClick(e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (canvas.width / rect.width);
    const y = (e.clientY - rect.top) * (canvas.height / rect.height);
    const now = Date.now();

    if (now - lastTapTime < 300) {
        // Double Tap
        clearTimeout(tapTimeout);
        showMarker(e.clientX - rect.left, e.clientY - rect.top, true);
        processShot(true, x, y);
        lastTapTime = 0;
    } else {
        // Single Tap Wait
        lastTapTime = now;
        tapTimeout = setTimeout(() => {
            showMarker(e.clientX - rect.left, e.clientY - rect.top, false);
            processShot(false, x, y);
        }, 300);
    }
}

function showMarker(x, y, made) {
    const m = document.createElement('div');
    m.className = 'shot-marker';
    m.style.left = x + 'px';
    m.style.top = y + 'px';
    m.style.backgroundColor = made ? '#2ecc71' : '#e74c3c';
    document.getElementById('courtWrapper').appendChild(m);
    setTimeout(() => m.remove(), 600);
}

function showStatusPopup(msg, type) {
    const d = document.createElement('div');
    d.textContent = msg;
    d.className = 'status-popup ' + type;
    d.style.backgroundColor = type === 'made' ? '#2ecc71' : type === 'miss' ? '#e74c3c' : '#3498db';
    if(type === 'undo') d.style.backgroundColor = '#95a5a6';
    
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 2000);
}

// --- Logic ---

function addFGA(team, player) {
    pendingStatAction = { team, player };
    document.getElementById('fgaPlayerName').textContent = player;
    document.getElementById('fgaModal').classList.add('active');
    setTimeout(setupCanvas, 100); // Wait for modal render
}

function processShot(made, x, y) {
    const { team, player } = pendingStatAction;
    const pts = isThreePointer(x, y, canvas.width) ? 3 : 2;
    
    // Save to History
    const action = {
        type: 'shot',
        team, player,
        made, points: pts,
        x, y, // coordinates for gallery
        timestamp: Date.now()
    };
    gameState.shotHistory.push(action);

    // Update Stats
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const pStats = tData.players[player];

    pStats.fga++;
    if (pts === 3) pStats.pa3++;

    if (made) {
        tData.score += pts;
        pStats.points += pts;
        pStats.fgm++;
        if (pts === 3) pStats.pm3++;
        showStatusPopup(`${player} +${pts}`, 'made');
    } else {
        showStatusPopup(`${player} Miss`, 'miss');
    }

    saveGameState();
    updateAllDisplays();
    closeModal('fgaModal');
}

function addRebound(team, player) {
    pendingStatAction = { team, player };
    document.getElementById('reboundPlayerName').textContent = player;
    document.getElementById('reboundModal').classList.add('active');
}

function addAssist(team, player) {
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const action = { type: 'assist', team, player };
    gameState.shotHistory.push(action);
    
    tData.players[player].ast++;
    
    showStatusPopup(`${player} AST`, 'assist');
    saveGameState();
    updateAllDisplays();
}

function addSteal(team, player) {
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const action = { type: 'steal', team, player };
    gameState.shotHistory.push(action);
    
    tData.players[player].stl++;
    
    showStatusPopup(`${player} STEAL`, 'steal');
    saveGameState();
    updateAllDisplays();
}

function addBlock(team, player) {
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const action = { type: 'block', team, player };
    gameState.shotHistory.push(action);
    
    tData.players[player].blk++;
    
    showStatusPopup(`${player} BLOCK`, 'block');
    saveGameState();
    updateAllDisplays();
}

function addFoul(team, player) {
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const pStats = tData.players[player];
    
    if (pStats.fouls >= 6) return; // Already fouled out
    
    const action = { type: 'foul', team, player };
    gameState.shotHistory.push(action);
    
    pStats.fouls++;
    
    if (pStats.fouls >= 6) {
        showStatusPopup(`${player} FOULED OUT!`, 'foulout');
    } else {
        showStatusPopup(`${player} FOUL (${pStats.fouls}/6)`, 'foul');
    }
    
    saveGameState();
    updateAllDisplays();
}

function addFreeThrow(team, player) {
    pendingStatAction = { team, player };
    document.getElementById('ftPlayerName').textContent = player;
    document.getElementById('ftModal').classList.add('active');
}

function confirmRebound(type) {
    const { team, player } = pendingStatAction;
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    
    const action = { type: 'rebound', team, player, subType: type };
    gameState.shotHistory.push(action);

    if (type === 'offensive') tData.players[player].oreb++;
    else tData.players[player].dreb++;

    showStatusPopup(`${player} ${type.toUpperCase()} RB`, 'reb');
    saveGameState();
    updateAllDisplays();
    closeModal('reboundModal');
}

function confirmFreeThrow(made) {
    const { team, player } = pendingStatAction;
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    const pStats = tData.players[player];
    
    const action = { type: 'freethrow', team, player, made };
    gameState.shotHistory.push(action);
    
    pStats.fta++;
    
    if (made) {
        tData.score += 1;
        pStats.points += 1;
        pStats.ftm++;
        showStatusPopup(`${player} FT MADE +1`, 'made');
    } else {
        showStatusPopup(`${player} FT MISS`, 'miss');
    }
    
    saveGameState();
    updateAllDisplays();
    closeModal('ftModal');
}

// Manual Score (from Scoreboard Page)
function manualScore(team, points) {
    pendingStatAction = { team, points };
    const select = document.getElementById('manualScorerSelect');
    select.innerHTML = '<option value="">Select Scorer...</option>';
    
    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    Object.keys(tData.players).forEach(p => {
        select.innerHTML += `<option value="${p}">${p}</option>`;
    });

    document.getElementById('manualScoreModal').classList.add('active');
}

function confirmManualScore() {
    const player = document.getElementById('manualScorerSelect').value;
    if(!player) return;
    
    const { team, points } = pendingStatAction;
    
    // Treat manual score as a "Made Shot" at center court (0,0) just for data consistency
    // or just don't map it. Let's map it to null coordinates.
    const action = {
        type: 'shot',
        team, player,
        made: true, points,
        x: null, y: null,
        timestamp: Date.now()
    };
    gameState.shotHistory.push(action);

    const tData = gameState[team === 'home' ? 'homeTeam' : 'awayTeam'];
    tData.score += points;
    
    const pStats = tData.players[player];
    pStats.points += points;
    pStats.fgm++;
    pStats.fga++;
    if(points === 3) { pStats.pm3++; pStats.pa3++; }

    saveGameState();
    updateAllDisplays();
    closeModal('manualScoreModal');
}

function undoLastAction() {
    if (gameState.shotHistory.length === 0) return alert("Nothing to undo.");
    
    const last = gameState.shotHistory.pop();
    const tData = gameState[last.team === 'home' ? 'homeTeam' : 'awayTeam'];
    const pStats = tData.players[last.player];

    if (last.type === 'shot') {
        pStats.fga--;
        if (last.points === 3) pStats.pa3--;
        
        if (last.made) {
            tData.score -= last.points;
            pStats.points -= last.points;
            pStats.fgm--;
            if (last.points === 3) pStats.pm3--;
        }
    } else if (last.type === 'rebound') {
        if (last.subType === 'offensive') pStats.oreb--;
        else pStats.dreb--;
    } else if (last.type === 'assist') {
        pStats.ast--;
    } else if (last.type === 'steal') {
        pStats.stl--;
    } else if (last.type === 'block') {
        pStats.blk--;
    } else if (last.type === 'foul') {
        pStats.fouls--;
    } else if (last.type === 'freethrow') {
        pStats.fta--;
        if (last.made) {
            tData.score -= 1;
            pStats.points -= 1;
            pStats.ftm--;
        }
    }

    showStatusPopup("Undo Successful", 'undo');
    saveGameState();
    updateAllDisplays();
}

// --- Updates & Rendering ---

function updateAllDisplays() {
    updateScoringDisplay();
    updateStatsTracker();
    updateBoxScore();
}

function updateScoringDisplay() {
    document.getElementById('homeNameDisplay').textContent = gameState.homeTeam.name;
    document.getElementById('awayNameDisplay').textContent = gameState.awayTeam.name;
    document.getElementById('home-score').textContent = gameState.homeTeam.score;
    document.getElementById('guest-score').textContent = gameState.awayTeam.score;
}

function updateStatsTracker() {
    document.getElementById('statsHomeTeamName').textContent = gameState.homeTeam.name;
    document.getElementById('statsAwayTeamName').textContent = gameState.awayTeam.name;

    const render = (teamKey, divId) => {
        const div = document.getElementById(divId);
        div.innerHTML = '';
        const players = gameState[teamKey].players;
        const teamName = teamKey === 'homeTeam' ? 'home' : 'away';

        Object.keys(players).forEach(p => {
            const row = document.createElement('div');
            row.className = 'player-stats-row';
            const playerStats = players[p];
            const isFouledOut = playerStats.fouls >= 6;
            const foulBtnStyle = isFouledOut ? 'background:#e74c3c' : 'background:#e67e22';
            row.innerHTML = `
                <div class="player-name-col" ${isFouledOut ? 'style="opacity: 0.6; text-decoration: line-through;"' : ''}>${p}</div>
                <div class="stat-buttons-col">
                    <button class="stat-btn" style="background:#3498db" onclick="addRebound('${teamName}', '${p}')">REB</button>
                    <button class="stat-btn" style="background:#16a085" onclick="addFreeThrow('${teamName}', '${p}')">FT</button>
                    <button class="stat-btn" style="background:#9b59b6" onclick="addAssist('${teamName}', '${p}')">Asts</button>
                    <button class="stat-btn" style="background:#f39c12" onclick="addSteal('${teamName}', '${p}')">STL</button>
                    <button class="stat-btn" style="background:#c0392b" onclick="addBlock('${teamName}', '${p}')">BLK</button>
                    <button class="stat-btn" style="${foulBtnStyle}" onclick="addFoul('${teamName}', '${p}')" ${isFouledOut ? 'disabled' : ''}>F: ${playerStats.fouls}</button>
                    <button class="stat-btn" style="background:#e67e22" onclick="addFGA('${teamName}', '${p}')">FGA</button>
                </div>
            `;
            div.appendChild(row);
        });
        
        // Add Global Undo Button at bottom of list
        const undoRow = document.createElement('div');
        undoRow.style.padding = '10px';
        undoRow.innerHTML = `<button class="btn btn-secondary" style="width:100%" onclick="undoLastAction()">Undo Last Action</button>`;
        div.appendChild(undoRow);
    };

    render('homeTeam', 'homeStatsTracker');
    render('awayTeam', 'awayStatsTracker');
}

function updateBoxScore() {
    document.getElementById('boxHomeTeamTitle').textContent = gameState.homeTeam.name;
    document.getElementById('boxAwayTeamTitle').textContent = gameState.awayTeam.name;
    
    // Headers
    const headers = `<tr><th>Player</th><th>PTS</th><th>FG</th><th>3PT</th><th>FT</th><th>OREB</th><th>DREB</th><th>AST</th><th>STL</th><th>BLK</th><th>FOULS</th></tr>`;
    document.getElementById('homeStatsHead').innerHTML = headers;
    document.getElementById('awayStatsHead').innerHTML = headers;

    const renderRows = (team, tbodyId) => {
        const tbody = document.getElementById(tbodyId);
        tbody.innerHTML = '';
        Object.entries(gameState[team].players).forEach(([name, s]) => {
            const astCount = s.ast || 0;
            const stlCount = s.stl || 0;
            const blkCount = s.blk || 0;
            const foulCount = s.fouls || 0;
            const ftmCount = s.ftm || 0;
            const ftaCount = s.fta || 0;
            const isFouledOut = foulCount >= 6;
            tbody.innerHTML += `
                <tr style="${isFouledOut ? 'opacity: 0.6; background: rgba(231, 76, 60, 0.2);' : ''}">
                    <td>${name}</td>
                    <td>${s.points}</td>
                    <td>${s.fgm}/${s.fga}</td>
                    <td>${s.pm3}/${s.pa3}</td>
                    <td>${ftmCount}/${ftaCount}</td>
                    <td>${s.oreb}</td>
                    <td>${s.dreb}</td>
                    <td>${astCount}</td>
                    <td>${stlCount}</td>
                    <td>${blkCount}</td>
                    <td style="${isFouledOut ? 'background: #e74c3c; font-weight: bold;' : ''}">${foulCount}</td>
                </tr>
            `;
        });
    };
    renderRows('homeTeam', 'homeStatsBody');
    renderRows('awayTeam', 'awayStatsBody');
}

function drawMiniShotMap(canvasId, teamShort) {
    const c = document.getElementById(canvasId);
    if (!c) return;
    const ctx = c.getContext('2d');
    
    drawCourt(ctx, c.width, c.height); // Draw base
    
    // Overlay shots
    gameState.shotHistory.forEach(s => {
        if (s.team === teamShort && s.type === 'shot' && s.x !== null) {
            // Scale coords
            const scaleX = c.width / 350; // assuming original canvas width 350
            const scaleY = c.height / 329; // assuming original canvas height 329
            
            ctx.beginPath();
            ctx.arc(s.x * scaleX, s.y * scaleY, 4, 0, Math.PI*2);
            ctx.fillStyle = s.made ? '#2ecc71' : '#e74c3c';
            ctx.fill();
            ctx.stroke();
        }
    });
}

function initializePlayerButtons() {
    const homeContainer = document.getElementById('homePlayerButtons');
    const awayContainer = document.getElementById('awayPlayerButtons');
    
    homeContainer.innerHTML = '';
    awayContainer.innerHTML = '';
    
    Object.keys(gameState.homeTeam.players).forEach(playerName => {
        const btn = document.createElement('button');
        btn.className = 'player-btn';
        btn.textContent = playerName;
        btn.onclick = () => drawPlayerShotMap('home', playerName);
        homeContainer.appendChild(btn);
    });
    
    Object.keys(gameState.awayTeam.players).forEach(playerName => {
        const btn = document.createElement('button');
        btn.className = 'player-btn';
        btn.textContent = playerName;
        btn.onclick = () => drawPlayerShotMap('away', playerName);
        awayContainer.appendChild(btn);
    });
}

function drawPlayerShotMap(team, playerName) {
    const c = document.getElementById('playerShotMap');
    const titleEl = document.getElementById('selectedPlayerTitle');
    const ctx = c.getContext('2d');
    
    titleEl.textContent = playerName;
    drawCourt(ctx, c.width, c.height);
    
    // Overlay shots for specific player
    gameState.shotHistory.forEach(s => {
        if (s.team === team && s.player === playerName && s.type === 'shot' && s.x !== null) {
            const scaleX = c.width / 350;
            const scaleY = c.height / 329;
            
            ctx.beginPath();
            ctx.arc(s.x * scaleX, s.y * scaleY, 4, 0, Math.PI*2);
            ctx.fillStyle = s.made ? '#2ecc71' : '#e74c3c';
            ctx.fill();
            ctx.stroke();
        }
    });
}

function saveGameState() { localStorage.setItem('basketballGame', JSON.stringify(gameState)); }
function loadGameState() {
    const s = localStorage.getItem('basketballGame');
    if(s) {
        gameState = JSON.parse(s);
        // Migration: add ast, fouls, and ft properties to existing players if missing
        Object.keys(gameState.homeTeam.players).forEach(player => {
            if (!gameState.homeTeam.players[player].hasOwnProperty('ast')) {
                gameState.homeTeam.players[player].ast = 0;
            }
            if (!gameState.homeTeam.players[player].hasOwnProperty('fouls')) {
                gameState.homeTeam.players[player].fouls = 0;
            }
            if (!gameState.homeTeam.players[player].hasOwnProperty('ftm')) {
                gameState.homeTeam.players[player].ftm = 0;
            }
            if (!gameState.homeTeam.players[player].hasOwnProperty('fta')) {
                gameState.homeTeam.players[player].fta = 0;
            }
            if (!gameState.homeTeam.players[player].hasOwnProperty('stl')) {
                gameState.homeTeam.players[player].stl = 0;
            }
            if (!gameState.homeTeam.players[player].hasOwnProperty('blk')) {
                gameState.homeTeam.players[player].blk = 0;
            }
        });
        Object.keys(gameState.awayTeam.players).forEach(player => {
            if (!gameState.awayTeam.players[player].hasOwnProperty('ast')) {
                gameState.awayTeam.players[player].ast = 0;
            }
            if (!gameState.awayTeam.players[player].hasOwnProperty('fouls')) {
                gameState.awayTeam.players[player].fouls = 0;
            }
            if (!gameState.awayTeam.players[player].hasOwnProperty('ftm')) {
                gameState.awayTeam.players[player].ftm = 0;
            }
            if (!gameState.awayTeam.players[player].hasOwnProperty('fta')) {
                gameState.awayTeam.players[player].fta = 0;
            }
            if (!gameState.awayTeam.players[player].hasOwnProperty('stl')) {
                gameState.awayTeam.players[player].stl = 0;
            }
            if (!gameState.awayTeam.players[player].hasOwnProperty('blk')) {
                gameState.awayTeam.players[player].blk = 0;
            }
        });
    }
}
function closeModal(id) { document.getElementById(id).classList.remove('active'); }