import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import * as passport from 'passport';
async function bootstrap ()
{
    const app = await NestFactory.create( AppModule );

    app.useGlobalPipes( new ValidationPipe() );


    app.enableCors( {
        origin: "http://localhost:3000",
        methods: "GET,HEAD,PUT,PATCH,POST,DELETE",
        allowedHeaders: "Content-Type, Authorization",
        credentials: true,
    } );

    await app.listen( process.env.PORT ?? 5000, '0.0.0.0' );

    console.log( `🚀 Server running on port ${ process.env.PORT ?? 5000 }` );
    console.log( `⏰ Timezone: ${ process.env.TZ }` );
    console.log( `📅 Server time: ${ new Date().toString() }` );
    console.log( `📊 Current time in Karachi: ${ new Date().toLocaleString( 'en-US', { timeZone: 'Asia/Karachi' } ) }` );
}
bootstrap();
