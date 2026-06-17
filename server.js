const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);

// maxHttpBufferSize: 100MB per evitare blocchi con l'invio di video o file grandi
// transports: forziamo l'uso di websocket e polling per massima compatibilità con Render
const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    maxHttpBufferSize: 1e8,
    transports: ['websocket', 'polling']
});

// Configurazione file statici (Risolve definitivamente il "Not Found" e la favicon online)
app.use(express.static(path.join(__dirname)));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Mappa globale degli utenti attivi
const activeUsersMap = {};

io.on('connection', (socket) => {
    // Genera un identificativo temporaneo iniziale, che verrà subito sovrascritto
    const initialUsername = `Utente_${Math.floor(1000 + Math.random() * 9000)}`;
    
    activeUsersMap[socket.id] = {
        name: initialUsername,
        avatar: null
    };

    // Comunica al client i dati iniziali di connessione
    socket.emit('init', { username: initialUsername });
    io.emit('update-users', activeUsersMap);

    // Riceve il profilo REALE scelto dall'utente (Nome e Avatar)
    socket.on('update-profile', (data) => {
        const oldName = activeUsersMap[socket.id]?.name || initialUsername;
        
        if (activeUsersMap[socket.id]) {
            activeUsersMap[socket.id].name = data.name || activeUsersMap[socket.id].name;
            activeUsersMap[socket.id].avatar = data.avatar || activeUsersMap[socket.id].avatar;
        }

        // Messaggio di sistema solo se l'utente inserisce il suo vero nome per la prima volta
        if (oldName.startsWith('Utente_') && data.name && !data.name.startsWith('Utente_')) {
            io.emit('system-message', `${data.name} è entrato nella chat.`);
        } else if (oldName !== data.name && !data.name.startsWith('Utente_')) {
            io.emit('system-message', `${oldName} ha cambiato nome in ${data.name}.`);
        }

        // Sincronizza la lista utenti corretta per tutti
        io.emit('update-users', activeUsersMap);
    });

    // Gestione dei messaggi (Testo, Immagine, Audio, Video, File)
    socket.on('chat-message', (msgData) => {
        const user = activeUsersMap[socket.id] || { name: 'Anonimo', avatar: null };
        
        // Protezione: se per qualsiasi motivo sul server c'è il nome temporaneo ma l'utente ha già scelto
        // un nome nel client, usiamo i dati inviati nel messaggio per riallineare il server
        if (user.name.startsWith('Utente_') && msgData.clientUsername) {
            user.name = msgData.clientUsername;
            user.avatar = msgData.clientAvatar;
            activeUsersMap[socket.id] = { name: user.name, avatar: user.avatar };
            io.emit('update-users', activeUsersMap);
        }

        const payload = {
            id: msgData.id || 'msg_' + Date.now(),
            username: user.name, 
            avatar: user.avatar,
            text: msgData.text || '',
            image: msgData.image || null,
            audio: msgData.audio || null,
            video: msgData.video || null,
            file: msgData.file || null,
            fileName: msgData.fileName || null,
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        };

        io.emit('chat-message', payload);
    });

    // Disconnessione atomica immediata (Risolve il bug degli utenti fantasma su Render)
    socket.on('disconnect', () => {
        const user = activeUsersMap[socket.id];
        if (user) {
            // Mostra il nome REALE quando l'utente abbandona, a patto che non sia il codice temporaneo
            if (!user.name.startsWith('Utente_')) {
                io.emit('system-message', `${user.name} ha abbandonato la chat.`);
            }
            delete activeUsersMap[socket.id];
        }
        io.emit('update-users', activeUsersMap);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`🚀 LiveRoom attiva su http://localhost:${PORT}`);
});