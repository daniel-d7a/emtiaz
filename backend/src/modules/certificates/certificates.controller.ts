import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../../auth/public.decorator';
import { Roles } from '../../auth/roles.decorator';
import {
  IssueCertificatesDto,
  RevokeCertificateDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { renderCertificateOgPng } from './certificate-og';
import { CertificatesService } from './certificates.service';

@Controller()
export class CertificatesController {
  constructor(private readonly certificates: CertificatesService) {}

  // ---------- Teacher endpoints ----------

  @Get('api/teacher/groups/:groupId/certificates')
  @Roles('TEACHER')
  listGroupCertificates(
    @Req() req: Request,
    @Param('groupId', ParseUUIDPipe) groupId: string,
  ) {
    return this.certificates.listGroupCertificates(req.user!.id, groupId);
  }

  @Post('api/teacher/groups/:groupId/certificates')
  @Roles('TEACHER')
  issueCertificates(
    @Req() req: Request,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body(new ZodBodyPipe(IssueCertificatesDto))
    dto: z.infer<typeof IssueCertificatesDto>,
  ) {
    return this.certificates.issueCertificates(req.user!.id, groupId, dto);
  }

  @Patch('api/teacher/certificates/:id/revoke')
  @Roles('TEACHER')
  revokeCertificate(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBodyPipe(RevokeCertificateDto))
    dto: z.infer<typeof RevokeCertificateDto>,
  ) {
    return this.certificates.revokeCertificate(req.user!.id, id, dto);
  }

  // ---------- Student endpoints ----------

  @Get('api/student/certificates')
  @Roles('STUDENT')
  listStudentCertificates(@Req() req: Request) {
    return this.certificates.listStudentCertificates(req.user!.id);
  }

  // ---------- Public endpoints ----------

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('api/public/certificates/:code')
  getPublicCertificate(@Param('code') code: string) {
    return this.certificates.getPublicCertificate(code);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('api/public/certificates/:code/og.png')
  async getPublicCertificateOg(
    @Param('code') code: string,
    @Res() res: Response,
  ) {
    const cert = await this.certificates.getPublicCertificate(code);
    const png = renderCertificateOgPng(cert);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(png);
  }
}
