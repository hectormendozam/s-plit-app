import { Body, Controller, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Config } from '../common/config';
import { missing } from '../common/errors';
import { Public } from './access';
import { DemoDto, LoginDto } from './identity.dto';
import { Identity } from './identity.service';

@Controller('auth')
export class IdentityController {
  constructor(
    private readonly identity: Identity,
    private readonly config: Config,
  ) {}
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() input: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.login(input.slug, input.email, input.password, req, res);
  }
  @Public()
  @Post('demo')
  @HttpCode(200)
  demo(@Body() input: DemoDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!this.config.demo) throw missing();
    return this.identity.login(
      input.slug,
      input.role === 'KITCHEN' ? 'cocina@split.demo' : 'admin@split.demo',
      'split-demo-2026',
      req,
      res,
    );
  }
  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.identity.logout(req, res);
  }
}
