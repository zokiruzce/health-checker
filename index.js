require('dotenv').config();
const axios = require('axios');
const winston = require('winston');
const path = require('path');
const services = require('./services.json');

const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.json()
    ),
    transports: [
        new winston.transports.File({ filename: path.join(__dirname, 'logs/combined.log') }),
        new winston.transports.File({ filename: path.join(__dirname, 'logs/errors.log'), level: 'error' })
    ]
});
// Вывод на консоль
if (process.env.NODE_ENV !== 'production'){
     logger.add(new winston.transports.Console({
        format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
        )
    }))
};

const lastStatuses = {};
async function checkService(service){
    const startTime = Date.now();
    try{
        const response = await axios.get(service.url, { timeout: 3000 });
        const responseTime = Date.now() - startTime;
        const previousStatus = lastStatuses[service.name];
        if(previousStatus === undefined || previousStatus === 'DOWN'){
            logger.info(`[HEALTH OK] ${service.name} работает стабильно. Время ответа: ${responseTime}ms`);
        }
        lastStatuses[service.name] = 'UP';
    } catch (error) {
        const previousStatus = lastStatuses[service.name];
        // Фиксируем падение конкретной программы
        if (previousStatus === undefined || previousStatus === 'UP') {
            let reason = error.message;
            if (error.response) {
                reason = `код ошибки HTTP ${error.response.status}`;
            } else if (error.code === 'ECONNREFUSED') {
                reason = 'нет связи (программа выключена)';
            } else if (error.code === 'ECONNABORTED') {
                reason = 'превышено время ожидания ответа (timeout)';
            }

            // Это критическая запись, она автоматически попадет в logs/errors.log
            logger.error(`[CRITICAL] ${service.name} УПАЛ! Причина: ${reason}`);
        }

        // Записываем, что статус теперь DOWN, но НЕ прерываем работу всего скрипта
        lastStatuses[service.name] = 'DOWN';
    
    }
}

// Запуск всех проверок параллельно
async function runAllChecks() {
    // Promise.allSettled гарантирует, что даже если один промис упадет с ошибкой,остальные всё равно будут обработаны до конца.
    await Promise.allSettled(services.map(service => checkService(service)));
}

const INTERVAL = 5000; // 5 секунд
logger.info(`Мониторинг запущен. Контролируем сервисов: ${services.length}. Интервал: ${INTERVAL / 1000}с`);

// Запускаем бесконечный цикл проверок
setInterval(runAllChecks, INTERVAL);

// Первая проверка при старте
runAllChecks();